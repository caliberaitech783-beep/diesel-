// People the owner lets see every report for every site (30-12-2026), view only: no right to make, edit, approve or
// delete an entry comes with it. Akshay Dixit is also known by his name in Pulse, in case his login is spelt otherwise.
const logins = ['siddharthhoonka', 'akshaydixit'], names = ['akshay dixit'];
const key = value => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export const reportViewer = person => logins.includes(key(person?.login)) || names.includes(key(person?.name ?? person?.person?.name));
