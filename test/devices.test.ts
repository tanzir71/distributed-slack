/** Removing a device changes its owner's identity key, so what is left on the device opens and adds nothing. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chan, find, has, Team, until, views, wait } from './sim.ts'
import { b64, text, unb64 } from '../src/core/bytes.ts'
import { principal, unseal, type Principal } from '../src/core/crypto.ts'
import { currentEpoch, makeCert } from '../src/core/membership.ts'
import { parseLink, type Workspace } from '../src/core/workspace.ts'

/** Everything these keys open in the sealed letters that someone holds, as text. A thief might get hold of all of them. */
const opened = (from: Workspace, keys: Principal[]): string => from.db.all("SELECT body FROM events WHERE stream='mail' AND body IS NOT NULL")
  .flatMap(r => keys.map(k => unseal(k, JSON.parse(text(r.body)), from.ws + '|mail'))).filter(Boolean).map(l => JSON.stringify(l)).join('\n')
const secrets = (w: Workspace, except = new Set<string>()) => [...w.keys].filter(([id]) => !except.has(id)).map(([, k]) => b64(k.secret))
const active = (w: Workspace, dev: string) => !!w.state.devices.get(dev)?.active
const settled = (all: Workspace[]) => until('everyone has the same keys', () => new Set(all.map(w => currentEpoch(w.state).epoch!.id + currentEpoch(w.state).stale)).size === 1 && !currentEpoch(all[0].state).stale, 9000)

/** Uses a device's program to sign up another device with whatever identity key it holds, as a thief would. */
function sneak(w: Workspace, identity: Principal, person: string): string {
  const dev = principal()
  w.me = dev
  w.post('control', { t: 'device', device: makeCert(identity, dev, w.net.id, 'Not yours', 'laptop', Date.now(), person) }, {}, currentEpoch(w.state).epoch!.control)
  return dev.id
}
const meet = async (x: Workspace, ...all: Workspace[]) => { for (const w of all) { x.backoff.clear(); await x.dial(w.net.id) } }

/** Ada, Ben with a laptop and more devices, and Cy. */
async function team(t: Team, more = ['Ben phone']) {
  const a = await t.create('Ada'), link = a.createInvite({ uses: 5 }).link
  const b = await t.join(link, 'Ben'), c = await t.join(link, 'Cy'), rest: Workspace[] = []
  for (const device of more) {
    const w = await t.begin(b.createInvite({ kind: 'device' }).link)
    await until(device + ' can finish', () => w.canFinish(), 9000)
    w.finish({ person: '', device })
    rest.push(w)
    await until('all know ' + device, () => [a, b, c, ...rest].every(x => active(x, w.me.id) && x.state.people.size === 3 && x.convs.size > 0), 9000)
  }
  return { a, b, c, rest, all: [a, b, c, ...rest] }
}

test('a removed device cannot open later keys with the old identity key', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone] } = await team(t)
  a.setRole(b.myPerson, 'admin')
  await until('the phone is an admin too', () => phone.role() === 'admin')
  const room = b.createChannel({ name: 'hiring', topic: '', kind: 'private', people: [c.myPerson] })
  await until('the phone has the room', () => phone.convs.has(room) && c.convs.has(room))
  const invite = phone.createInvite({ uses: 5 }).link
  await until('all know the invite', () => [a, b, c].every(w => w.state.inviteList.has(principal(unb64(parseLink(invite).s)).id)))
  // What stays on the phone: its own key, the identity key, and the secrets of links it made.
  const identity = phone.identity!, held = [phone.me, identity, principal(unb64(parseLink(invite).s))], person = b.myPerson, id = phone.me.id
  assert.ok(opened(b, held).includes(secrets(phone)[0]), 'the test can open letters at all')
  t.split([phone], [a, b, c])
  const before = new Set([...a.keys.keys(), ...b.keys.keys(), ...c.keys.keys(), ...phone.keys.keys()])

  b.removeDevice(id)
  await until('the others know', () => [a, c].every(w => !active(w, id)))
  await settled([a, b, c])
  a.rotate()
  c.createChannel({ name: 'budget', topic: '', kind: 'private', people: [person] })
  c.direct([person])
  await until('Ben has the new rooms', () => b.convs.size === 4 && b.channels.size === 4)
  await settled([a, b, c])
  await wait(200)
  for (const w of [a, b, c]) {
    const loot = opened(w, held), made = secrets(w, before)
    assert.ok(made.length >= 4, 'new keys were made')
    for (const s of made) assert.ok(!loot.includes(s), 'the removed device can open a key that was made after its removal')
  }
  for (const w of [a, b, c]) assert.ok(!opened(w, held).includes(b64(b.identity!.seed)), 'the new identity key leaked')
  // The link it made does not let anyone in either. The phone still says yes, since it has not heard.
  const x = await t.begin(invite)
  await until('Eve can join by the phone\'s account', () => x.canFinish())
  x.finish({ person: 'Eve', device: 'Eve laptop' })
  t.split([phone], [a, b, c], false)
  await until('the claim has arrived', () => [a, b, c].every(w => w.control.some(e => e.dev === x.me.id)))
  for (const w of [a, b, c]) assert.equal(w.state.people.size, 3, 'an invite made on the removed device still works')
  await until('Eve is told', () => x.info.mode === 'removed' && !!x.whyNot())
  // Nobody else noticed anything.
  b.send(chan(b), { text: 'Still here' })
  c.send(room, { text: 'Only for us' })
  await until('the team goes on', () => has(a, 'Still here') && has(b, 'Only for us'))
})

test('a removed device cannot add a device with the old identity key', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone] } = await team(t)
  const identity = phone.identity!, person = b.myPerson, id = phone.me.id
  t.split([phone], [a, b, c])
  b.removeDevice(id)
  await until('the others know', () => [a, c].every(w => !active(w, id)))
  // It claims to have added a device before it heard of its removal.
  const early = sneak(phone, identity, person)
  assert.ok(active(phone, early), 'by its own account the new device is in')
  t.split([phone], [a, b, c], false)
  await meet(phone, a, b, c)
  await until('the claim has arrived', () => [a, b, c].every(w => w.control.some(e => e.dev === early)))
  for (const w of [a, b, c]) assert.ok(!active(w, early), 'a device was added at the same time with the old identity key')
  // And again, now that it knows.
  await until('the phone knows', () => phone.control.some(e => e.op.t === 'undevice'))
  const late = sneak(phone, identity, person)
  await meet(phone, a, b, c)
  await until('the second claim has arrived', () => [a, b, c].every(w => w.control.some(e => e.dev === late)))
  for (const w of [a, b, c]) assert.ok(!active(w, late), 'a device was added afterwards with the old identity key')
})

test('two devices that remove each other are both out, and the third one makes the new key', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone, desk] } = await team(t, ['Ben phone', 'Ben desktop'])
  const old = b.identity!, person = b.myPerson, held = [b.me, phone.me, old], mine = [b.me.id, phone.me.id]
  t.split([b], [phone]); t.split([b, phone], [a, c, desk])
  b.removeDevice(phone.me.id)
  phone.removeDevice(b.me.id)
  const ids = [b.identity!.id, phone.identity!.id]
  t.split([b], [a, c, desk], false)
  await until('one side is known', () => [a, c, desk].every(w => !active(w, mine[1])))
  t.split([phone], [a, c, desk], false)
  await meet(phone, a, c, desk)
  await until('both are out', () => [a, c, desk].every(w => mine.every(d => !active(w, d))), 9000)
  await until('the third device made a key of its own', () => [a, c, desk].every(w => { const p = w.state.people.get(person)!; return p.key && p.key !== old.id && !ids.includes(p.key) && p.key === desk.identity!.id }), 9000)
  await settled([a, c, desk])
  a.rotate()
  await until('the desktop follows', () => desk.keys.has(currentEpoch(a.state).epoch!.members))
  const now = currentEpoch(a.state).epoch!
  for (const s of [now.control, now.members]) assert.ok(!opened(a, [...held, ...[b, phone].flatMap(w => w.identities)]).includes(b64(a.keys.get(s)!.secret)), 'a device that was pushed out can open the newest key')
  desk.send(chan(desk), { text: 'From the desktop' })
  await until('it still belongs', () => has(a, 'From the desktop') && has(c, 'From the desktop'))
  await until('both see that they are out', () => b.info.mode === 'removed' && phone.info.mode === 'removed')
})

test('two devices that make the next key at the same moment agree on one, and lose nothing', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone, tablet] } = await team(t, ['Ben phone', 'Ben tablet'])
  await t.quit(c); await t.quit(phone)
  t.split([a], [b, tablet]); t.split([b], [tablet])
  // Ada removes the phone, and both of Ben's devices hear only that.
  a.removeDevice(phone.me.id)
  for (const w of [b, tablet]) {
    t.split([a], [w], false)
    await until('it hears', () => !active(w, phone.me.id))
    t.split([a], [w])
  }
  await until('both have made a key', () => [b, tablet].every(w => w.person()!.key && w.person()!.key !== w.myPerson), 9000)
  const made = [b, tablet].map(w => w.identity!.id)
  assert.notEqual(made[0], made[1])
  b.setMark('star', 'from-laptop', true); tablet.setMark('star', 'from-tablet', true)
  t.split([a], [b, tablet], false); t.split([b], [tablet], false)
  await until('one key is left', () => new Set([a, b, tablet].map(w => w.state.people.get(b.myPerson)!.key)).size === 1 && b.identity!.id === tablet.identity!.id, 9000)
  assert.ok(made.includes(b.identity!.id))
  await until('both can read what the other wrote meanwhile', () => [b, tablet].every(w => w.mark('star', 'from-laptop') && w.mark('star', 'from-tablet')), 9000)
  const kit = b.recoveryKit()
  await until('the kit counts on both', () => views.summary(tablet).kit > 0)
  await until('Ada has it all', () => a.digest('mail') === b.digest('mail') && a.digest('control') === b.digest('control'))
  const n = await t.begin(kit)
  await until('it brings the account back', () => n.canFinish(), 9000)
  n.finish({ person: '', device: 'New laptop' })
  await until('with everything', () => !!n.mark('star', 'from-laptop') && !!n.mark('star', 'from-tablet'), 9000)
})

test('a removed device cannot undo its removal by pushing back, or by taking a role away', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone] } = await team(t)
  a.setRole(b.myPerson, 'owner')
  await until('Ben is an owner everywhere', () => phone.role() === 'owner' && c.state.people.get(b.myPerson)!.role === 'owner')
  t.split([phone], [a, b, c])
  b.removeDevice(phone.me.id)
  phone.postControl({ t: 'remove', person: c.myPerson, cut: {} })
  phone.setRole(b.myPerson, 'member')
  t.split([phone], [a, b, c], false)
  await meet(phone, a, b, c)
  await until('its claims have arrived', () => [a, b, c].every(w => w.control.some(e => e.op.t === 'remove')))
  for (const w of [a, b, c]) {
    assert.ok(!active(w, phone.me.id), 'the removed device came back')
    assert.equal(w.state.people.get(b.myPerson)!.role, 'owner')
    assert.ok(w.state.people.get(c.myPerson)!.active)
  }
})

test('people and devices that were offline during the change catch up', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone, desk] } = await team(t, ['Ben phone', 'Ben desktop'])
  c.postControl({ t: 'vouch', person: b.myPerson })
  a.postControl({ t: 'vouch', person: b.myPerson })
  await until('Ben is checked', () => [a, b, c, desk].every(w => w.state.people.get(b.myPerson)!.vouched.length === 2))
  const words = views.safetyWords(c, b.myPerson), kit = views.summary(b), held = [phone.me, phone.identity!], id = phone.me.id
  assert.equal(kit.people.find(p => p.id === b.myPerson)!.rekeyed, 0)
  t.split([c], [a, b, phone, desk]); t.split([desk], [a, b, phone])
  // Cy knows nothing of this, and opens a private channel for Ben in the meantime.
  b.removeDevice(id)
  b.setMark('star', chan(b), true)
  await until('Ada knows', () => !active(a, id) && a.state.people.get(b.myPerson)!.key === b.identity!.id)
  const room = c.createChannel({ name: 'offline', topic: '', kind: 'private', people: [b.myPerson] })
  c.send(room, { text: 'Written before I heard' })
  t.split([c], [a, b, phone, desk], false); t.split([desk], [a, b, phone], false)
  await until('Cy and the desktop know', () => [c, desk].every(w => !active(w, id) && w.state.people.get(b.myPerson)!.key === b.identity!.id), 9000)
  await until('the desktop has the new identity key', () => desk.identity!.id === b.identity!.id && desk.myPerson === b.myPerson)
  await until('and shares what is personal', () => !!desk.mark('star', chan(desk)))
  await until('the room has a new key', () => [b, c, desk].every(w => w.channelOf(room).keys.length > 1 && has(w, 'Written before I heard')), 9000)
  c.send(room, { text: 'Written after' })
  await until('Ben reads it on both devices', () => has(b, 'Written after') && has(desk, 'Written after'))
  const key = c.db.get('SELECT key FROM events WHERE id=?', find(c, 'Written after'))!.key as string
  assert.ok(!opened(c, held).includes(b64(c.keys.get(key)!.secret)), 'the key Cy writes with now is open to the removed phone')
  // Everyone who had checked Ben is asked to do it again, with new words.
  assert.deepEqual(views.safetyWords(c, b.myPerson), views.safetyWords(b, c.myPerson))
  assert.deepEqual(views.safetyWords(c, b.myPerson), views.safetyWords(desk, c.myPerson))
  assert.notDeepEqual(views.safetyWords(c, b.myPerson), words)
  const seen = views.summary(c).people.find(p => p.id === b.myPerson)!
  assert.ok(!seen.checked && seen.lapsed && seen.rekeyed > 0 && !seen.vouched.length)
  c.vouch(b.myPerson, views.safetyWords(c, b.myPerson))
  assert.ok(views.summary(c).people.find(p => p.id === b.myPerson)!.checked)
  assert.throws(() => a.vouch(b.myPerson, words), /changed/)
})

test('after a removal the old recovery kit is refused, and a new one brings everything back', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone] } = await team(t)
  const k = await t.keeper(a)
  await until('it serves everyone', () => k.links.size === 4)
  const dm = b.direct([a.myPerson])
  b.send(dm, { text: 'Before the change' })
  b.send(chan(b), { text: 'In general' })
  b.setMark('star', chan(b), true)
  await until('Ada has both', () => has(a, 'Before the change') && has(a, 'In general'))
  const old = b.recoveryKit(), person = b.myPerson
  assert.ok(views.summary(b).kit > 0)
  b.removeDevice(phone.me.id)
  assert.equal(views.summary(b).kit, 0, 'the app says there is no working kit')
  assert.ok(views.summary(b).kitOld > 0, 'and that an older one stopped working')
  b.send(dm, { text: 'After the change' })
  const kit = b.recoveryKit()
  assert.ok(views.summary(b).kit > 0)
  await until('Ada has it all', () => has(a, 'After the change') && !active(a, phone.me.id) && c.state.people.get(person)!.key === b.identity!.id)
  await wait(300)
  await t.quit(b); await t.quit(phone); await t.quit(c)
  const x = await t.begin(old)
  await until('the old kit is turned down with a reason', () => /out of date/.test(x.whyNot()))
  assert.equal(x.canFinish(), false)
  const n = await t.begin(kit)
  await until('the new kit is accepted', () => n.canFinish())
  n.finish({ person: '', device: 'New laptop' })
  await until('all messages are back', () => ['Before the change', 'After the change', 'In general'].every(m => has(n, m)), 9000)
  assert.equal(n.myPerson, person)
  assert.equal(n.person()!.name, 'Ben')
  await until('personal things too', () => !!n.mark('star', chan(n)))
  n.send(chan(n), { text: 'Back again' })
  await until('Ada hears', () => has(a, 'Back again'))
  const again = await t.restart(n)
  assert.equal(again.myPerson, person)
  assert.ok(has(again, 'Before the change') && again.isMember())
  again.send(chan(again), { text: 'After a restart' })
  await until('it still works', () => has(a, 'After a restart'))
})

test('an old kit that slips in through someone who has not heard is put out again, and told why', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone] } = await team(t)
  const old = b.recoveryKit(), at = b.net.id, dir = b.dir
  t.split([c], [a, b, phone])
  b.removeDevice(phone.me.id)
  const key = b.identity!.id
  for (const w of [a, b, phone]) await t.quit(w)
  const x = await t.begin(old)
  await until('Cy lets it in', () => x.canFinish(), 9000)
  x.finish({ person: '', device: 'Late laptop' })
  await until('Cy lists it', () => active(c, x.me.id))
  // Cy, who does not know better, makes a room for the two of them.
  const room = c.createChannel({ name: 'planning', topic: '', kind: 'private', people: [b.myPerson] })
  await until('it is in the room', () => x.convs.has(room))
  t.net.block(c.net.id, at, false)
  const back = await t.reopen(dir, at)
  await until('Cy hears', () => c.state.people.get(back.myPerson)!.key === key && !active(c, x.me.id), 9000)
  await until('it is told', () => x.info.mode === 'removed' && /out of date/.test(x.whyNot()), 9000)
  await settled([back, c])
  c.send(room, { text: 'Only for Ben' })
  await until('Ben reads it', () => has(back, 'Only for Ben'), 9000)
  const { epoch } = currentEpoch(c.state), now = c['channelKey'](c.channels.get(c.convs.get(room)![0])!)
  for (const id of [epoch!.control, epoch!.members, now.id]) assert.ok(!opened(c, [x.me, x.identity!]).includes(b64(c.keys.get(id)!.secret)), 'it can open a key that is in use')
})

test('a workspace from an older version opens, keeps its members, and then changes the key', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone, desk] } = await team(t, ['Ben phone', 'Ben desktop'])
  const old = b.identity!, held = [phone.me, old]
  const room = b.createChannel({ name: 'hiring', topic: '', kind: 'private', people: [c.myPerson] })
  await until('Cy has the room', () => c.convs.has(room) && desk.convs.has(room))
  for (const w of [b, desk]) w['upkeep'] = () => {}
  // What the older version wrote: a removal that says nothing about the identity key.
  b.postControl({ t: 'undevice', device: phone.me.id, cut: {} })
  await until('all know', () => [a, c, desk].every(w => !active(w, phone.me.id)))
  for (const w of [a, c]) assert.equal(w.state.people.get(b.myPerson)!.key, old.id)
  await wait(200)
  // Older files name neither the person nor earlier keys.
  delete b.info.person
  b.save()
  const again = await t.restart(b)
  assert.equal(again.myPerson, a.state.people.get(old.id)!.id)
  await until('the key changed', () => [a, c, again, desk].every(w => { const k = w.state.people.get(old.id)!.key; return k && k !== old.id }), 9000)
  await until('nothing in use is open to the phone', () => {
    const key = c['channelKey'](c.channelOf(room))!.id, { epoch, stale } = currentEpoch(c.state)
    const loot = opened(c, held)
    return !stale && [key, epoch!.members, epoch!.control].every(k => !loot.includes(b64(c.keys.get(k)!.secret)))
  }, 9000)
  again.send(room, { text: 'Under the new key' })
  await until('the others read it', () => has(c, 'Under the new key') && has(desk, 'Under the new key'), 9000)
})

test('an always-on device goes by the new key too', async () => {
  const t = new Team()
  const { a, b, c, rest: [phone] } = await team(t)
  const k = await t.keeper(a)
  await until('it serves everyone', () => k.links.size === 4 && b.state.keepers.size === 1)
  const old = phone.identity!, person = b.myPerson, kit = b.recoveryKit()
  b.removeDevice(phone.me.id)
  await until('it has the new list', () => k.acl.people.some(p => p[0] === person && p[4] === b.identity!.id), 9000)
  await until('and all that came with it', () => k.digest('mail') === b.digest('mail') && k.digest('control') === b.digest('control'))
  const { id: added, link } = b.createInvite({ kind: 'device' })
  await until('the link is on it', () => k.digest('control') === b.digest('control') && k.digest('mail') === b.digest('mail') && k.acl.invites.some(i => i[0] === added), 9000)
  for (const w of [a, b, c, phone]) await t.quit(w)
  // The old key gets nowhere, even with nobody else online.
  const x = await t.begin(kit)
  await until('the old kit is refused', () => /out of date/.test(x.whyNot()))
  const dev = principal(), cert = makeCert(old, dev, x.net.id, 'Not yours', 'laptop', Date.now(), person)
  x.me = dev
  x.info.mode = 'member'
  x.db.setKv('admission', { cert, person: old.pub, invite: null, proof: '' })
  await meet(x, { net: k.net } as Workspace)
  await wait(400)
  assert.equal([...k.links].filter(l => l.remote?.kind === 'member').length, 0, 'a device with the old key was let in')
  // A device that was added properly is served before an admin's app has sent a new list.
  const n = await t.begin(link)
  await until('it can finish', () => n.canFinish(), 9000)
  n.finish({ person: '', device: 'Ben tablet' })
  await until('it is served', () => [...k.links].some(l => l.remote?.kind === 'member' && l.remote.person === person), 9000)
})
