import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// Who approves Diesel indents over Telegram, what each indent is waiting for, and what was decided.
// Kept in the shared database so a decision shows for every person and every Entry workspace.
export const phoneKey = value => String(value ?? '').replace(/\D/g, '').slice(-10);

// `prefix` names the set of tables: indents and purchase orders each keep their own approvers and requests.
export function createIndentApprovalStore(db, prefix = 'indent', options = {}) {
  const named = sql => prefix === 'indent' ? sql : sql.replaceAll('indent_', prefix + '_');
  db.exec(named(`CREATE TABLE IF NOT EXISTS indent_approvers (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, pulse_login TEXT NOT NULL,
      chat_id TEXT UNIQUE, linked_at TEXT, added_by TEXT NOT NULL, added_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS indent_approval_requests (
      doc TEXT PRIMARY KEY, rev INTEGER NOT NULL, number TEXT NOT NULL, caption TEXT NOT NULL, status TEXT NOT NULL,
      sent INTEGER NOT NULL DEFAULT 0, decided_by TEXT, decided_login TEXT, decided_chat TEXT, decided_at TEXT, reason TEXT,
      requested_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS indent_approval_messages (
      doc TEXT NOT NULL, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL, PRIMARY KEY (doc, chat_id));
    CREATE TABLE IF NOT EXISTS indent_reason_prompts (chat_id TEXT PRIMARY KEY, doc TEXT NOT NULL, message_id INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS indent_quantity_prompts (chat_id TEXT PRIMARY KEY, doc TEXT NOT NULL, message_id INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS indent_approval_otps (doc TEXT NOT NULL, approver TEXT NOT NULL, name TEXT NOT NULL, login TEXT, chat TEXT, salt TEXT NOT NULL,
      hash TEXT NOT NULL, expires_at TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, done_at TEXT, done_how TEXT, PRIMARY KEY (doc, approver));`));
  // A person's Telegram chat, per bot, from the number they shared with it. Lists that share a bot find their people here.
  db.exec(`CREATE TABLE IF NOT EXISTS telegram_contacts (bot TEXT NOT NULL, phone TEXT NOT NULL, chat_id TEXT NOT NULL, linked_at TEXT NOT NULL, PRIMARY KEY (bot, phone))`);
  const bot = options.bot ?? prefix;
  // People linked to this list before the shared contacts table existed count for every list on the same bot (payment
  // advices on the PO bot), matched by their mobile number.
  db.prepare(named(`INSERT OR IGNORE INTO telegram_contacts (bot, phone, chat_id, linked_at) SELECT ?, phone, chat_id, COALESCE(linked_at, '') FROM indent_approvers WHERE chat_id IS NOT NULL`)).run(bot);
  const contactChat = phone => db.prepare('SELECT chat_id FROM telegram_contacts WHERE bot=? AND phone=?').get(bot, phoneKey(phone))?.chat_id ?? null;
  const withChat = row => row && { ...row, chat_id: row.chat_id ?? contactChat(row.phone) };
  const hashOf = (salt, code) => createHash('sha256').update(salt + ':' + code).digest('hex');
  // The requested litres and the litres the approver sanctioned.
  const columns = new Set(db.prepare(named('PRAGMA table_info(indent_approval_requests)')).all().map(column => column.name));
  for (const column of ['litres', 'sanctioned']) if (!columns.has(column)) db.exec(named('ALTER TABLE indent_approval_requests ADD COLUMN ') + column + ' REAL');
  const run = (sql, ...values) => db.prepare(named(sql)).run(...values);
  const one = (sql, ...values) => db.prepare(named(sql)).get(...values);
  const many = (sql, ...values) => db.prepare(named(sql)).all(...values);
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const request = doc => one('SELECT * FROM indent_approval_requests WHERE doc=?', doc);

  return {
    approvers: () => many('SELECT * FROM indent_approvers ORDER BY name COLLATE NOCASE, id').map(withChat),
    linkedApprovers: () => many('SELECT * FROM indent_approvers ORDER BY id').map(withChat).filter(row => row.chat_id),
    approverByChat: chatId => one('SELECT * FROM indent_approvers WHERE chat_id=?', String(chatId))
      ?? many('SELECT * FROM indent_approvers ORDER BY id').map(withChat).find(row => row.chat_id === String(chatId)),
    contactChat,
    // Remembers the chat of a number shared with this bot, whichever list it is on.
    linkContact: (phone, chatId, now) => {
      db.prepare('DELETE FROM telegram_contacts WHERE bot=? AND chat_id=? AND phone<>?').run(bot, String(chatId), phoneKey(phone));
      db.prepare('INSERT OR REPLACE INTO telegram_contacts (bot, phone, chat_id, linked_at) VALUES (?,?,?,?)').run(bot, phoneKey(phone), String(chatId), now);
    },
    // One-time codes: each approver of a request gets their own, kept only as a salted hash, valid until it expires.
    issueOtps(doc, approvers, now, minutes = 60) {
      return transaction(() => {
        run('DELETE FROM indent_approval_otps WHERE doc=?', doc);
        const expires = new Date(Date.parse(now) + minutes * 60000).toISOString();
        return approvers.map(person => {
          const code = String(randomInt(0, 1000000)).padStart(6, '0'), salt = randomBytes(8).toString('hex');
          run('INSERT INTO indent_approval_otps (doc, approver, name, login, chat, salt, hash, expires_at) VALUES (?,?,?,?,?,?,?,?)', doc, person.key, person.name, person.login ?? null, person.chat ?? null, salt, hashOf(salt, code), expires);
          return { ...person, code, expires };
        });
      });
    },
    otps: doc => many('SELECT doc, approver, name, login, chat, expires_at, tries, done_at, done_how FROM indent_approval_otps WHERE doc=? ORDER BY rowid', doc),
    // ok, done (already given), expired, locked (3 wrong tries), wrong, missing.
    checkOtp(doc, approver, code, now) {
      return transaction(() => {
        const row = one('SELECT * FROM indent_approval_otps WHERE doc=? AND approver=?', doc, approver);
        if (!row) return 'missing';
        if (row.done_at) return 'done';
        if (row.tries >= 3) return 'locked';
        if (row.expires_at < now) return 'expired';
        const given = Buffer.from(hashOf(row.salt, String(code ?? '').trim())), expected = Buffer.from(row.hash);
        if (given.length === expected.length && timingSafeEqual(given, expected)) {
          run('UPDATE indent_approval_otps SET done_at=?, done_how=? WHERE doc=? AND approver=?', now, 'OTP', doc, approver);
          return 'ok';
        }
        run('UPDATE indent_approval_otps SET tries=tries+1 WHERE doc=? AND approver=?', doc, approver);
        return 'wrong';
      });
    },
    markOtpDone: (doc, approver, how, now) => run('UPDATE indent_approval_otps SET done_at=?, done_how=? WHERE doc=? AND approver=? AND done_at IS NULL', now, how, doc, approver).changes > 0,
    reasonPrompt: (chatId, messageId) => one('SELECT * FROM indent_reason_prompts WHERE chat_id=?' + (messageId === undefined ? '' : ' AND message_id=?'), String(chatId), ...(messageId === undefined ? [] : [messageId])),
    clearReasonPrompt: chatId => run('DELETE FROM indent_reason_prompts WHERE chat_id=?', String(chatId)),
    approverByLogin: login => one('SELECT * FROM indent_approvers WHERE lower(pulse_login)=? ORDER BY id', String(login ?? '').trim().toLowerCase()),
    pending: () => many("SELECT * FROM indent_approval_requests WHERE status='pending' ORDER BY requested_at"),
    recent: () => many("SELECT * FROM indent_approval_requests WHERE status<>'pending' ORDER BY decided_at DESC LIMIT 20"),
    addApprover({ name, phone, pulseLogin }, addedBy, now) {
      const key = phoneKey(phone);
      if (!/^[A-Za-z][A-Za-z .'-]{1,79}$/.test(name)) throw Error('Enter the person’s name (letters only, up to 80).');
      if (!/^[6-9]\d{9}$/.test(key)) throw Error('Enter a 10-digit Indian mobile number.');
      if (!/^[\w.@-]{2,80}$/.test(pulseLogin)) throw Error('Enter the person’s Pulse username.');
      if (one('SELECT 1 FROM indent_approvers WHERE phone=?', key)) throw Error('This mobile number is already on the list.');
      run('INSERT INTO indent_approvers (name, phone, pulse_login, added_by, added_at) VALUES (?,?,?,?,?)', name, key, pulseLogin, addedBy, now);
    },
    removeApprover: id => run('DELETE FROM indent_approvers WHERE id=?', id).changes > 0,
    // A phone number links to one Telegram chat. Linking again from another chat moves it.
    link(phone, chatId, now) {
      return transaction(() => {
        const approver = one('SELECT * FROM indent_approvers WHERE phone=?', phoneKey(phone));
        if (!approver) return null;
        run('UPDATE indent_approvers SET chat_id=NULL, linked_at=NULL WHERE chat_id=? AND id<>?', String(chatId), approver.id);
        run('UPDATE indent_approvers SET chat_id=?, linked_at=? WHERE id=?', String(chatId), now, approver.id);
        return approver;
      });
    },
    request,
    requests: docs => new Map(docs.map(doc => [doc, request(doc)]).filter(([, found]) => found)),
    // A saved or re-saved indent starts a fresh request; the earlier messages are returned to be closed.
    open({ doc, rev, number, caption, litres = null }, now) {
      return transaction(() => {
        const earlier = many('SELECT chat_id, message_id FROM indent_approval_messages WHERE doc=?', doc);
        run('DELETE FROM indent_approval_messages WHERE doc=?', doc);
        run('DELETE FROM indent_reason_prompts WHERE doc=?', doc);
        run('DELETE FROM indent_quantity_prompts WHERE doc=?', doc);
        run(`INSERT INTO indent_approval_requests (doc, rev, number, caption, status, requested_at, litres) VALUES (?,?,?,?,'pending',?,?)
          ON CONFLICT(doc) DO UPDATE SET rev=excluded.rev, number=excluded.number, caption=excluded.caption, status='pending', sent=0,
          decided_by=NULL, decided_login=NULL, decided_chat=NULL, decided_at=NULL, reason=NULL, requested_at=excluded.requested_at,
          litres=excluded.litres, sanctioned=NULL`,
          doc, rev, number, caption, now, litres);
        return earlier;
      });
    },
    // A request taken back, because its record is being edited: nothing is left to decide. Returns its messages to be closed.
    withdraw(doc) {
      return transaction(() => {
        const found = request(doc), messages = many('SELECT chat_id, message_id FROM indent_approval_messages WHERE doc=?', doc);
        for (const table of ['indent_approval_messages', 'indent_reason_prompts', 'indent_quantity_prompts', 'indent_approval_otps', 'indent_approval_requests']) run('DELETE FROM ' + table + ' WHERE doc=?', doc);
        return found ? { request: found, messages } : null;
      });
    },
    sent(doc, chatId, messageId) {
      run('INSERT OR REPLACE INTO indent_approval_messages (doc, chat_id, message_id) VALUES (?,?,?)', doc, String(chatId), messageId);
      run('UPDATE indent_approval_requests SET sent=(SELECT COUNT(*) FROM indent_approval_messages WHERE doc=?) WHERE doc=?', doc, doc);
    },
    messages: doc => many('SELECT chat_id, message_id FROM indent_approval_messages WHERE doc=?', doc),
    // The first decision stands. Returns { request, decided: true } for it and decided: false for anyone later.
    decide(doc, status, approver, now, { sanctioned = null, reason = null } = {}) {
      return transaction(() => {
        const found = request(doc);
        if (!found) return null;
        if (found.status !== 'pending') return { request: found, decided: false };
        run('UPDATE indent_approval_requests SET status=?, decided_by=?, decided_login=?, decided_chat=?, decided_at=?, sanctioned=?, reason=? WHERE doc=?',
          status, approver.name, approver.pulse_login, approver.chat_id, now, sanctioned, reason, doc);
        run('DELETE FROM indent_quantity_prompts WHERE doc=?', doc);
        return { request: request(doc), decided: true };
      });
    },
    // Approve on Telegram first asks for the sanction quantity; the approver's next number answers it.
    promptQuantity: (chatId, doc, messageId) =>
      run('INSERT OR REPLACE INTO indent_quantity_prompts (chat_id, doc, message_id) VALUES (?,?,?)', String(chatId), doc, messageId),
    quantityPrompt: chatId => one('SELECT * FROM indent_quantity_prompts WHERE chat_id=?', String(chatId)),
    clearQuantityPrompt: chatId => run('DELETE FROM indent_quantity_prompts WHERE chat_id=?', String(chatId)),
    promptReason: (chatId, doc, messageId) =>
      run('INSERT OR REPLACE INTO indent_reason_prompts (chat_id, doc, message_id) VALUES (?,?,?)', String(chatId), doc, messageId),
    // The decliner's reply to the bot's question becomes the reason, once.
    answerReason(chatId, messageId, reason) {
      return transaction(() => {
        const prompt = one('SELECT * FROM indent_reason_prompts WHERE chat_id=? AND message_id=?', String(chatId), messageId);
        if (!prompt) return null;
        run('DELETE FROM indent_reason_prompts WHERE chat_id=?', String(chatId));
        const found = request(prompt.doc);
        if (!found || found.status !== 'declined' || found.decided_chat !== String(chatId)) return null;
        run('UPDATE indent_approval_requests SET reason=? WHERE doc=?', reason, prompt.doc);
        return request(prompt.doc);
      });
    },
  };
}
