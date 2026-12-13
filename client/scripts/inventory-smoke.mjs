import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { Client } from "colyseus.js";

async function loadTs(path, globals = {}) {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
	const module = { exports: {} };
	vm.runInNewContext(compiled, { exports: module.exports, console, crypto, TextEncoder, AbortSignal, ...globals });
	return module.exports;
}
const { AccountStore, FREE_COSMETICS } = await loadTs("../src/account/store.ts");
const db = new PGlite();
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const tokenA = "test.account-a.signature";
const tokenB = "test.account-b.signature";
const storageData = new Map();
const storage = {
	getItem: key => storageData.get(key) ?? null,
	setItem: (key, value) => storageData.set(key, value),
	removeItem: key => storageData.delete(key)
};
async function asUser(user, sql, params = []) {
	return db.transaction(async tx => {
		await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
		await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user || ""]);
		return tx.query(sql, params);
	});
}
const rowsFor = async user => (await asUser(user, "select * from public.mytragor_inventory()")).rows;
let offline = false;
let malformed = false;
let gate = null;
const requests = [];
async function fakeFetch(input, init) {
	const request = new Request(input, init);
	const url = new URL(request.url);
	assert.equal(url.origin, "https://local-test.supabase.co");
	const bearer = request.headers.get("Authorization");
	const user = bearer === `Bearer ${tokenA}` ? A : bearer === `Bearer ${tokenB}` ? B : null;
	requests.push({ path: url.pathname, user });
	if (offline) return Response.json({ message: "Rede indisponivel" }, { status: 503 });
	if (url.pathname === "/auth/v1/user") return Response.json(user ? { id: user } : { message: "Invalid JWT" }, { status: user ? 200 : 401 });
	if (url.pathname === "/rest/v1/rpc/mytragor_feature_status") {
		return Response.json((await asUser(user, "select * from public.mytragor_feature_status('accounts_and_decks')")).rows);
	}
	assert.equal(url.pathname, "/rest/v1/rpc/mytragor_inventory");
	if (malformed) return Response.json([{ item_id: 7 }]);
	const rows = await rowsFor(user);
	if (gate) { const wait = gate; gate = null; await wait; }
	const offset = Number(url.searchParams.get("offset") || 0);
	const limit = Number(url.searchParams.get("limit") || 200);
	return Response.json(rows.slice(offset, offset + limit));
}
const clientFor = token => createClient("https://local-test.supabase.co", "sb_publishable_test", {
	auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
	global: { fetch: fakeFetch, headers: token ? { Authorization: `Bearer ${token}` } : {} }
});
const env = { MYTRAGOR_INVENTORY_ENABLED: "true", SUPABASE_URL: "https://local-test.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" };
const features = await loadTs("../../server/src/features.ts", { process: { env }, fetch: fakeFetch });
const server = await loadTs("../../server/src/inventory.ts", {
	process: { env }, fetch: fakeFetch,
	require: name => { assert.equal(name, "./features"); return features; }
});
try {
	await db.exec(`
		create role anon nologin; create role authenticated nologin;
		create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
		create schema auth; create table auth.users(id uuid primary key);
		create function auth.uid() returns uuid language sql stable as
			$$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
		grant usage on schema public, auth to anon, authenticated;
		grant execute on function auth.uid() to anon, authenticated;
		insert into auth.users values ('${A}'), ('${B}');
	`);
	for (const name of ["202612020001_accounts_decks.sql", "202612020002_cosmetic_inventory.sql", "202612020003_feature_releases.sql"]) {
		await db.exec(await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"));
	}
	await db.exec("update mytragor_feature_releases set control='forced_on' where id='accounts_and_decks'");
	const baseline = await rowsFor(null);
	const identities = items => Array.from(items, item => `${item.category}/${item.item_id}`).sort();
	assert.deepEqual(identities(baseline), identities(FREE_COSMETICS));
	assert.deepEqual(identities(server.FREE_COSMETICS), identities(FREE_COSMETICS));
	assert.equal(baseline.length, 19);
	await db.exec(`
		insert into public.mytragor_cosmetics(id,category) values
			('sleeve-only-a','sleeve'), ('playmat-only-b','playmat'), ('icon-only-a','icon'),
			('disabled-a','sleeve'), ('unowned','sleeve');
		insert into public.mytragor_cosmetic_ownership(user_id,item_id) values
			('${A}','sleeve-only-a'), ('${A}','icon-only-a'), ('${A}','disabled-a'), ('${B}','playmat-only-b');
		update public.mytragor_cosmetics set enabled=false where id='disabled-a';
	`);
	assert.ok((await rowsFor(A)).some(item => item.item_id === "sleeve-only-a"));
	assert.ok(!(await rowsFor(A)).some(item => item.item_id === "playmat-only-b"));
	assert.ok(!(await rowsFor(B)).some(item => item.item_id === "sleeve-only-a"));
	assert.ok(!(await rowsFor(null)).some(item => !item.free_for_all));
	assert.ok(!(await rowsFor(A)).some(item => item.item_id === "disabled-a"));
	assert.equal((await asUser(A, "select * from mytragor_cosmetic_ownership where user_id=$1", [B])).rows.length, 0);
	await assert.rejects(asUser(null, "select * from mytragor_cosmetic_ownership"));
	for (const user of [A, B, null]) {
		await assert.rejects(asUser(user, "insert into mytragor_cosmetic_ownership(user_id,item_id) values ($1,'unowned')", [A]));
		await assert.rejects(asUser(user, "update mytragor_cosmetic_ownership set user_id=$1", [B]));
		await assert.rejects(asUser(user, "delete from mytragor_cosmetic_ownership"));
		await assert.rejects(asUser(user, "update mytragor_cosmetics set free_for_all=true"));
		await assert.rejects(asUser(user, "select mytragor_require_cosmetic($1,'sleeve','sleeve-only-a')", [A]));
	}
	await assert.rejects(db.query("update mytragor_cosmetic_ownership set user_id=$1 where user_id=$2 and item_id='sleeve-only-a'", [B, A]));
	for (const [user, allowed, denied] of [[A, { sleeve: "sleeve-only-a" }, { playmat: "playmat-only-b" }], [B, { playmat: "playmat-only-b" }, { sleeve: "sleeve-only-a" }]]) {
		const deck = await asUser(user, "insert into mytragor_decks(user_id,payload) values ($1,$2) returning id", [user, { cards: [], accessories: allowed }]);
		await assert.rejects(asUser(user, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [user, { cards: [], accessories: denied }]));
		await assert.rejects(asUser(user, "update mytragor_decks set payload=$1 where id=$2", [{ cards: [], accessories: denied }, deck.rows[0].id]));
	}
	for (const accessories of [{ sleeve: 7 }, [], { playmat: "sleeve-only-a" }, { sleeve: "disabled-a" }, { sleeve: "unowned" }]) {
		await assert.rejects(asUser(A, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [A, { cards: [], accessories }]));
	}
	await assert.rejects(asUser(B, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [B, { cards: [], sleeveId: "sleeve-only-a" }]));
	await asUser(A, "insert into mytragor_profiles(user_id,avatar) values ($1,'icon-only-a')", [A]);
	await assert.rejects(asUser(B, "insert into mytragor_profiles(user_id,avatar) values ($1,'icon-only-a')", [B]));
	console.log("PASS Inventory DB: 19 free items; A/B/guest isolation, no self-grants/catalog writes, immutable grants, direct deck/profile/alias enforcement.");

	const store = new AccountStore(clientFor(tokenA), storage, () => {}, error => { throw error; }, true);
	store.setUser(A);
	assert.ok((await store.loadInventory()).some(item => item.item_id === "sleeve-only-a"));
	await assert.rejects(store.save({ cards: [], accessories: { playmat: "playmat-only-b" } }, A), /indisponivel/);
	storage.setItem("mytragor_decks", JSON.stringify([{ cards: [], accessories: { sleeve: "unowned" } }]));
	const original = storage.getItem("mytragor_decks");
	await assert.rejects(store.importLocal(), /indisponivel/);
	assert.equal(storage.getItem("mytragor_decks"), original);
	let release;
	gate = new Promise(resolve => { release = resolve; });
	const pending = store.loadInventory();
	while (gate !== null) await new Promise(resolve => setImmediate(resolve));
	store.setUser(B);
	release();
	await assert.rejects(pending, /conta mudou/);
	const storeB = new AccountStore(clientFor(tokenB), storage, () => {}, () => {}, true);
	storeB.setUser(B);
	assert.ok(!(await storeB.loadInventory()).some(item => item.item_id === "sleeve-only-a"));
	offline = true;
	await assert.rejects(storeB.loadInventory());
	assert.equal(storage.getItem("mytragor_decks"), original);
	offline = false;
	malformed = true;
	await assert.rejects(storeB.loadInventory(), /invalido/);
	malformed = false;
	// More than the Data API's first page must still be usable.
	await db.exec(`insert into mytragor_cosmetics(id,category,free_for_all)
		select 'free-extra-' || n, 'sleeve', true from generate_series(1,205) n`);
	assert.equal((await storeB.loadInventory()).length, 225);
	console.log("PASS Inventory client/SDK: available-item filtering, pagination, account-switch race, no forged cache, import/network preservation and malformed-response errors.");

	const authA = await server.resolveInventory(tokenA);
	const authB = await server.resolveInventory(tokenB);
	await assert.rejects(server.resolveInventory(), /crie uma para jogar/);
	server.requireCosmetic(authA.items, "sleeve", "sleeve-only-a");
	assert.throws(() => server.requireCosmetic(authB.items, "sleeve", "sleeve-only-a"));
	await assert.rejects(server.resolveInventory("forged.user.signature"), /sessao/);
	const match = { p1: { accessories: { sleeve: "sleeve-only-a" } }, p2: { accessories: { playmat: "playmat-only-b" } }, inventoryTokens: { p1: tokenA, p2: tokenB } };
	await server.validateMatchInventory(match);
	await assert.rejects(server.validateMatchInventory({ ...match, inventoryTokens: { p1: tokenB, p2: tokenB } }));
	await assert.rejects(server.validateMatchInventory({ p1: { sleeveId: "sleeve-only-a" } }));
	await server.validateMatchInventory({ ...match, p2: {}, bot: { accessories: { sleeve: "sleeve-only-a" } } }, true);
	await assert.rejects(server.validateMatchInventory({ ...match, p2: {}, bot: { accessories: { playmat: "playmat-only-b" } } }, true));
	await db.exec(`delete from mytragor_cosmetic_ownership where user_id='${A}' and item_id='sleeve-only-a'`);
	await assert.rejects(server.validateMatchInventory(match));
	offline = true;
	await assert.rejects(server.validateMatchInventory(match));
	offline = false;
	env.MYTRAGOR_INVENTORY_ENABLED = "false";
	await assert.rejects(server.resolveInventory(), /crie uma para jogar/);
	await assert.rejects(server.resolveInventory("forged.user.signature"), /sessao/);
	const oldMode = await server.resolveInventory(tokenA);
	assert.equal(oldMode.items.length, 19);
	assert.throws(() => server.requireCosmetic(oldMode.items, "sleeve", "sleeve-only-a"));
	assert.throws(() => server.requireCosmetic(oldMode.items, "sleeve", "free-extra-1"));
	env.MYTRAGOR_INVENTORY_ENABLED = "invalid";
	await assert.rejects(server.resolveInventory());
	console.log("PASS Inventory server: validated Auth, per-player ownership, direct-create/legacy-alias/bot bypasses denied, revocation/network failure rejected, compatibility mode never grants new art.");
	const requireServer = createRequire(new URL("../../server/package.json", import.meta.url));
	const { Server } = requireServer("colyseus");
	const { WebSocketTransport } = requireServer("@colyseus/ws-transport");
	const { LobbyRoom } = requireServer("./dist/rooms/LobbyRoom.js");
	const { SoloLobbyRoom } = requireServer("./dist/rooms/SoloLobbyRoom.js");
	const { MatchRoom } = requireServer("./dist/rooms/MatchRoom.js");
	const { SoloMatchRoom } = requireServer("./dist/rooms/SoloMatchRoom.js");
	const { SpectatorRoom } = requireServer("./dist/rooms/SpectatorRoom.js");
	const httpServer = createServer();
	const gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }), greet: false });
	for (const [name, room] of [["lobby", LobbyRoom], ["solo_lobby", SoloLobbyRoom], ["match", MatchRoom], ["solo_match", SoloMatchRoom], ["spectator", SpectatorRoom]]) gameServer.define(name, room);
	const originalFetch = globalThis.fetch;
	const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
	Object.assign(process.env, { ...env, MYTRAGOR_INVENTORY_ENABLED: "true" });
	globalThis.fetch = (input, init) => String(input instanceof Request ? input.url : input).startsWith("https://local-test.supabase.co/")
		? fakeFetch(input, init) : originalFetch(input, init);
	function nextMessage(room, type) {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => { off(); reject(new Error(`Timeout: ${type}`)); }, 8000);
			const off = room.onMessage(type, message => { clearTimeout(timer); off(); resolve(message); });
		});
	}
	const track = room => {
		for (const type of ["assign_slot", "lobby_state", "error", "initiative_state"]) room.onMessage(type, () => {});
		return room;
	};
	try {
		await db.exec(`insert into mytragor_cosmetic_ownership(user_id,item_id) values ('${A}','sleeve-only-a')`);
		await gameServer.listen(0, "127.0.0.1");
		const address = httpServer.address();
		assert.ok(address && typeof address !== "string");
		const client = new Client(`ws://127.0.0.1:${address.port}`);
		for (const name of ["lobby", "solo_lobby", "match", "solo_match"]) {
			await assert.rejects(client.create(name, {}), /crie uma para jogar/);
		}
		await assert.rejects(client.create("match", { p1: { accessories: { sleeve: "sleeve-only-a" } } }));
		await assert.rejects(client.create("solo_match", { inventoryTokens: { p1: tokenA }, bot: { accessories: { playmat: "playmat-only-b" } } }));
		const a = track(await client.create("lobby", { accessToken: tokenA }));
		const b = track(await client.joinById(a.id, { accessToken: tokenB }));
		const rejected = nextMessage(a, "error");
		a.send("choose_deck", { deckId: "a", leaderId: "Valbrak", cards: [], accessories: { playmat: "playmat-only-b" } });
		b.send("choose_deck", { deckId: "b", leaderId: "Katsu", cards: [], accessories: { playmat: "playmat-only-b" } });
		a.send("ready", { ready: true, accessToken: tokenA });
		b.send("ready", { ready: true, accessToken: tokenB });
		assert.match((await rejected).message, /indisponivel/);
		assert.equal(a.state.phase, "LOBBY");
		const loggedOut = nextMessage(a, "error");
		a.send("choose_deck", { deckId: "a", leaderId: "Valbrak", cards: [], accessories: { sleeve: "sleeve-only-a" } });
		a.send("ready", { ready: true, accessToken: null });
		b.send("ready", { ready: true, accessToken: tokenB });
		assert.match((await loggedOut).message, /crie uma para jogar/);
		const startA = nextMessage(a, "start_match");
		const startB = nextMessage(b, "start_match");
		a.send("ready", { ready: true, accessToken: tokenA });
		b.send("ready", { ready: true, accessToken: tokenB });
		const [ticketA, ticketB] = await Promise.all([startA, startB]);
		assert.equal(ticketA.matchRoomId, ticketB.matchRoomId);
		assert.ok(!JSON.stringify(ticketA).includes(tokenA) && !JSON.stringify(ticketB).includes(tokenB));
		const matchA = track(await client.joinById(ticketA.matchRoomId, { joinToken: ticketA.joinToken }));
		const matchB = track(await client.joinById(ticketB.matchRoomId, { joinToken: ticketB.joinToken }));
		await db.exec("update mytragor_feature_releases set control='forced_off' where id='accounts_and_decks'");
		await assert.rejects(client.create("lobby", { accessToken: tokenA }));
		await assert.rejects(client.create("solo_lobby", { accessToken: tokenB }));
		await assert.rejects(client.create("match", { inventoryTokens: { p1: tokenA, p2: tokenB } }));
		const guest = track(await client.create("lobby", {}));
		await guest.leave();
		assert.ok(matchA.connection.isOpen && matchB.connection.isOpen, "Suspension does not close an existing match");
		const badIcon = nextMessage(matchB, "error");
		matchB.send("set_name", { name: "Teste B", avatarId: "icon-only-a" });
		assert.match((await badIcon).message, /indisponivel/);
		await db.exec("update mytragor_feature_releases set control='forced_on' where id='accounts_and_decks'");
		await Promise.all([matchA.leave(), matchB.leave()]);

		const solo = track(await client.create("solo_lobby", { accessToken: tokenA }));
		const badBot = nextMessage(solo, "error");
		solo.send("choose_deck", { deckId: "human", leaderId: "Valbrak", cards: [], accessories: { sleeve: "sleeve-only-a" } });
		solo.send("choose_bot_deck", { deckId: "bot", leaderId: "Katsu", cards: [], accessories: { playmat: "playmat-only-b" } });
		solo.send("ready", { ready: true, accessToken: tokenA });
		assert.match((await badBot).message, /indisponivel/);
		const soloStart = nextMessage(solo, "start_match");
		solo.send("choose_bot_deck", { deckId: "bot", leaderId: "Katsu", cards: [], accessories: { sleeve: "sleeve-only-a" } });
		solo.send("ready", { ready: true, accessToken: tokenA });
		const soloTicket = await soloStart;
		const soloMatch = track(await client.joinById(soloTicket.matchRoomId, { joinToken: soloTicket.joinToken }));
		await soloMatch.leave();
		console.log("PASS Real Colyseus rooms: direct-create and A/B/bot bypasses rejected; lobby recovers; valid PvP/solo starts; suspension blocks new account rooms but preserves guest rooms and ongoing matches.");
	} finally {
		await gameServer.gracefullyShutdown(false);
		globalThis.fetch = originalFetch;
		for (const [key, value] of Object.entries(previousEnv)) {
			if (value === undefined) delete process.env[key]; else process.env[key] = value;
		}
	}
	console.log("NOT TESTED: hosted migration/RPC or real-account ownership; no remote changes made.");
} finally {
	await db.close();
}
