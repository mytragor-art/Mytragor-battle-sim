import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";

async function loadTs(path, globals = {}) {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
	const module = { exports: {} };
	vm.runInNewContext(compiled, { exports: module.exports, console, crypto, TextEncoder, AbortSignal, ...globals });
	return module.exports;
}
let browserClock = Date.parse("2099-01-01T00:00:00Z");
class BrowserDate extends Date { static now() { return browserClock; } }
const { ReleaseGate } = await loadTs("../src/account/releases.ts", { Date: BrowserDate });
const { AccountStore } = await loadTs("../src/account/store.ts");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const feature = "accounts_and_decks";
const releaseDate = "2026-12-20T13:00:00Z";
const db = new PGlite();
const migrations = await Promise.all(["202612020001_accounts_decks.sql", "202612020002_cosmetic_inventory.sql", "202612020003_feature_releases.sql"]
	.map(name => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8")));
const storageData = new Map();
const storage = {
	getItem: key => storageData.get(key) ?? null,
	setItem: (key, value) => storageData.set(key, value),
	removeItem: key => storageData.delete(key)
};
async function asRole(role, user, sql, params = []) {
	return db.transaction(async tx => {
		await tx.exec(`set local role ${role}`);
		await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user || ""]);
		return tx.query(sql, params);
	});
}
const asUser = (user, sql, params) => asRole(user ? "authenticated" : "anon", user, sql, params);
const status = async user => (await asUser(user, "select * from public.mytragor_feature_status($1)", [feature])).rows;
const hook = async (name, event) => (await asRole("supabase_auth_admin", null, `select public.${name}($1::jsonb) as result`, [event])).rows[0].result;
const setControl = control => db.query("update public.mytragor_feature_releases set control=$1 where id=$2", [control, feature]);
const tokenExpiry = Math.floor(Date.now() / 1000) + 3600;
const jwt = id => `e30.${Buffer.from(JSON.stringify({ sub: id, role: "authenticated", exp: tokenExpiry })).toString("base64url")}.test`;
const users = new Map([[A, { id: A, email: "a@example.invalid" }], [B, { id: B, email: "b@example.invalid" }]]);
const sessionFor = user => ({ access_token: jwt(user.id), token_type: "bearer", expires_in: 3600, refresh_token: `refresh-${user.id}`, user });
let offline = false;
let dataRequests = 0;
const seenAuth = [];
async function fakeFetch(input, init) {
	const request = new Request(input, init);
	const url = new URL(request.url);
	assert.equal(url.origin, "https://local-test.supabase.co", "Never contact a hosted database");
	if (offline) return Response.json({ message: "offline" }, { status: 503 });
	const user = [...users.keys()].find(id => request.headers.get("Authorization") === `Bearer ${jwt(id)}`) || null;
	const text = request.method === "GET" ? "" : await request.text();
	const body = text ? JSON.parse(text) : null;
	if (url.pathname === "/rest/v1/rpc/mytragor_feature_status") return Response.json(await status(user));
	if (url.pathname === "/rest/v1/mytragor_decks") {
		dataRequests++;
		assert.equal(request.method, "GET");
		return Response.json((await asUser(user, "select * from public.mytragor_decks order by id")).rows);
	}
	if (url.pathname.startsWith("/auth/v1/")) {
		seenAuth.push(url.pathname + url.search);
		if (url.pathname.endsWith("/signup")) {
			const result = await hook("mytragor_before_user_created", { user: { id: C, email: body.email, user_metadata: body.data } });
			if (result.error) return Response.json({ ...result.error, code: "hook_rejected" }, { status: result.error.http_code });
			await db.query("insert into auth.users(id) values ($1)", [C]);
			users.set(C, { id: C, email: body.email });
			return Response.json({ user: users.get(C), session: null });
		}
		if (url.pathname.endsWith("/token")) {
			const candidate = url.searchParams.get("grant_type") === "refresh_token"
				? [...users.values()].find(item => body.refresh_token === `refresh-${item.id}`)
				: [...users.values()].find(item => item.email === body.email && body.password === "test-password");
			if (!candidate) return Response.json({ message: "Invalid login credentials" }, { status: 400 });
			const claims = { sub: candidate.id, role: "authenticated", user_metadata: { early_access: true } };
			const result = await hook("mytragor_custom_access_token", { user_id: candidate.id, claims, authentication_method: "password" });
			if (result.error) return Response.json({ ...result.error, code: "hook_rejected" }, { status: result.error.http_code });
			return Response.json(sessionFor(candidate));
		}
		if (url.pathname.endsWith("/logout")) return new Response(null, { status: 204 });
	}
	throw new Error(`Unexpected request: ${request.method} ${url.pathname}`);
}
const clientFor = token => createClient("https://local-test.supabase.co", "sb_publishable_test", {
	auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
	global: { fetch: fakeFetch, headers: token ? { Authorization: `Bearer ${token}` } : {} }
});
const env = { SUPABASE_URL: "https://local-test.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" };
const server = await loadTs("../../server/src/features.ts", { process: { env }, fetch: fakeFetch });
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
	await db.exec(migrations[0]); await db.exec(migrations[1]);
	for (const user of [A, B]) {
		await asUser(user, "insert into mytragor_profiles(user_id,nickname) values ($1,'Preservar')", [user]);
		await asUser(user, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [user, { cards: [], deckName: "Rascunho preservado" }]);
	}
	const snapshot = async () => JSON.stringify((await db.query(`
		select (select jsonb_agg(p order by user_id) from mytragor_profiles p) as profiles,
		(select jsonb_agg(d order by id) from mytragor_decks d) as decks`)).rows);
	const original = await snapshot();
	await db.exec(migrations[2]);
	assert.equal(await snapshot(), original, "Migration never rewrites existing profiles/decks");
	assert.equal((await status(null))[0].starts_at.toISOString(), "2026-12-20T13:00:00.000Z");
	await db.exec("set time zone 'America/Sao_Paulo'");
	assert.equal((await db.query("select starts_at::text as local from mytragor_feature_releases")).rows[0].local, "2026-12-20 10:00:00-03");
	await db.exec("set time zone 'UTC'");
	for (const [instant, expected] of [["2026-12-20T12:59:59.999999Z", false], [releaseDate, true], ["2026-12-20T13:00:00.000001Z", true]]) {
		assert.equal((await db.query("select public.mytragor_release_open('scheduled',$1,$2) as enabled", [releaseDate, instant])).rows[0].enabled, expected);
	}
	for (const [control, expected] of [["forced_off", false], ["forced_on", true]]) {
		for (const instant of ["2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z"]) {
			assert.equal((await db.query("select public.mytragor_release_open($1,$2,$3) as enabled", [control, releaseDate, instant])).rows[0].enabled, expected);
		}
	}
	await db.query("update mytragor_feature_releases set starts_at=statement_timestamp()+interval '1 day' where id=$1", [feature]);
	const previousUpdate = (await db.query("select updated_at from mytragor_feature_releases")).rows[0].updated_at;
	await setControl("scheduled");
	assert.ok((await db.query("select updated_at from mytragor_feature_releases")).rows[0].updated_at >= previousUpdate);
	const configuredDate = (await db.query("select starts_at from mytragor_feature_releases")).rows[0].starts_at.toISOString();
	const seed = migrations[2].match(/insert into public\.mytragor_feature_releases[\s\S]*?on conflict \(id\) do nothing;/)[0];
	await db.exec(seed); await db.exec(seed);
	assert.equal((await db.query("select starts_at from mytragor_feature_releases")).rows[0].starts_at.toISOString(), configuredDate);
	await assert.rejects(db.exec("update mytragor_feature_releases set id='renamed' where id='accounts_and_decks'"));
	assert.equal((await asUser(B, "select mytragor_feature_available('missing') as enabled")).rows[0].enabled, false);
	await db.query("insert into mytragor_feature_releases(id,name,starts_at,control) values ('independent','Outro recurso',now(),'forced_on')");
	assert.equal((await status(null))[0].enabled, false);
	for (const user of [A, B, null]) {
		for (const table of ["mytragor_feature_releases", "mytragor_feature_early_access"]) {
			await assert.rejects(asUser(user, `select * from ${table}`));
			await assert.rejects(asUser(user, `delete from ${table}`));
		}
		await assert.rejects(asUser(user, "update mytragor_feature_releases set control='forced_on'"));
		await assert.rejects(asUser(user, "insert into mytragor_feature_early_access(feature_id,user_id) values ($1,$2)", [feature, A]));
		await assert.rejects(asUser(user, "select mytragor_feature_allowed($1,$2)", [feature, A]));
		await assert.rejects(asUser(user, "select mytragor_release_open('scheduled',$1,$2)", [releaseDate, "2099-01-01"]));
		await assert.rejects(asUser(user, "select mytragor_custom_access_token($1)", [{ user_id: A }]));
	}
	for (const user of [A, B]) {
		assert.equal((await status(user))[0].enabled, false);
		assert.equal((await asUser(user, "select * from mytragor_decks")).rows.length, 0);
		assert.equal((await asUser(user, "select * from mytragor_profiles")).rows.length, 0);
		assert.equal((await asUser(user, "update mytragor_profiles set nickname='blocked' returning *")).rows.length, 0);
		assert.equal((await asUser(user, "update mytragor_decks set payload=$1 returning *", [{ cards: [] }])).rows.length, 0);
		assert.equal((await asUser(user, "delete from mytragor_decks returning *")).rows.length, 0);
		await assert.rejects(asUser(user, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [user, { cards: [] }]));
	}
	assert.equal(await snapshot(), original);
	console.log("PASS DB: exact UTC/microsecond boundary and Brasilia timezone, overrides, independent releases, immutable ID, replay-safe seed, private calendar/allowlist, restrictive CRUD with old sessions, data preserved.");

	const auth = clientFor();
	assert.ok((await auth.auth.signUp({ email: "c@example.invalid", password: "test-password", options: { data: { admin: true, early_access: true } } })).error);
	assert.equal((await db.query("select count(*)::int as count from auth.users")).rows[0].count, 2);
	assert.ok((await auth.auth.signInWithPassword({ email: users.get(B).email, password: "test-password" })).error);
	assert.ok((await auth.auth.refreshSession({ refresh_token: `refresh-${B}` })).error);
	await asRole("service_role", null, "insert into mytragor_feature_early_access(feature_id,user_id) values ($1,$2)", [feature, A]);
	assert.equal((await status(A))[0].public_enabled, false);
	assert.equal((await status(A))[0].enabled, true);
	assert.equal((await status(B))[0].enabled, false);
	assert.equal((await status(null))[0].enabled, false);
	assert.equal((await asUser(A, "select * from mytragor_decks")).rows.length, 1);
	assert.equal((await asUser(A, "select * from mytragor_decks where user_id=$1", [B])).rows.length, 0);
	assert.equal((await auth.auth.signInWithPassword({ email: users.get(A).email, password: "test-password" })).error, null);
	await server.requireAccountsRelease(jwt(A));
	await assert.rejects(server.requireAccountsRelease(jwt(B)));
	await setControl("forced_off");
	assert.ok((await auth.auth.refreshSession({ refresh_token: `refresh-${A}` })).error, "Forced off also blocks early testers");
	await assert.rejects(server.requireAccountsRelease(jwt(A)));
	await setControl("forced_on");
	assert.equal((await auth.auth.signUp({ email: "c@example.invalid", password: "test-password" })).error, null);
	assert.equal((await auth.auth.signInWithPassword({ email: users.get(B).email, password: "test-password" })).error, null);
	assert.equal((await auth.auth.refreshSession({ refresh_token: `refresh-${B}` })).error, null);
	assert.equal((await auth.auth.signOut({ scope: "local" })).error, null);
	await setControl("scheduled");
	await db.query("update mytragor_feature_releases set starts_at=statement_timestamp()-interval '1 second' where id=$1", [feature]);
	assert.equal((await status(null))[0].enabled, true);
	assert.equal((await auth.auth.signInWithPassword({ email: users.get(B).email, password: "test-password" })).error, null);
	await auth.auth.signOut({ scope: "local" });
	assert.ok(seenAuth.includes("/auth/v1/token?grant_type=refresh_token"));
	console.log("PASS Auth contract: SDK signup/password/refresh call actual SQL hooks as supabase_auth_admin; before release denied, allowlisted A only, forced off denies A, after release allowed. GoTrue HTTP is simulated, not a hosted validation.");

	const sdk = clientFor(jwt(B));
	let effective = B;
	const gate = new ReleaseGate(async () => {
		const { data, error } = await sdk.rpc("mytragor_feature_status", { p_feature_id: feature });
		if (error) throw error;
		return data;
	}, () => { effective = gate.state?.enabled ? B : null; });
	const store = new AccountStore(sdk, storage, () => {}, error => { throw error; }, false, () => gate.require());
	await gate.refresh(); store.setUser(effective);
	assert.equal((await store.list()).length, 1);
	const cache = storageData.get(`mytragor.account.${B}.mytragor_decks`);
	storageData.set("mytragor_decks", JSON.stringify([{ cards: [], deckName: "Local" }]));
	storageData.set(`mytragor.account.${B}.mytragor_deck_edit_draft`, "private draft");
	const count = dataRequests;
	await setControl("forced_off");
	await assert.rejects(store.list());
	browserClock = Date.parse("1900-01-01T00:00:00Z");
	await gate.refresh();
	assert.equal(gate.state.enabled, false, "Changing the computer clock never changes release decisions");
	assert.equal(dataRequests, count, "Store preflight prevents a false empty list overwriting the private cache");
	assert.equal(storageData.get(`mytragor.account.${B}.mytragor_decks`), cache);
	store.setUser(effective);
	assert.equal(store.readDecks()[0].deckName, "Local");
	await store.save({ cards: [], deckName: "Visitante" }, null);
	assert.equal(storageData.get(`mytragor.account.${B}.mytragor_deck_edit_draft`), "private draft");
	await setControl("forced_on"); await gate.refresh(); store.setUser(effective);
	offline = true;
	await assert.rejects(gate.require());
	assert.equal(gate.state, null);
	assert.equal(effective, null);
	await assert.rejects(server.requireAccountsRelease(jwt(B)));
	assert.equal(storageData.get(`mytragor.account.${B}.mytragor_decks`), cache);
	offline = false;
	await gate.refresh();
	assert.equal(gate.state.enabled, true);
	const pending = [];
	const raced = new ReleaseGate(() => new Promise(resolve => pending.push(resolve)), () => {});
	const old = raced.refresh();
	raced.invalidate();
	pending.shift()([{ feature_id: feature, name: "test", starts_at: releaseDate, public_enabled: true, enabled: true }]);
	await assert.rejects(old, /conta mudou/i);
	assert.equal(raced.state, null, "An old account response cannot enable a new account");
	for (const payload of [[], [{}], [{ feature_id: feature, enabled: "true" }]]) {
		const malformed = new ReleaseGate(async () => payload, () => {});
		await assert.rejects(malformed.require());
		assert.equal(malformed.state, null);
	}
	assert.equal(await snapshot(), original, "Suspension and network errors do not delete data");
	console.log("PASS Client/server: no client clock decision, preflight before CRUD, guest writes preserved, private caches/drafts preserved on suspension/offline, malformed/outdated replies denied, reopen without data loss.");
	console.log("NOT APPLIED/PUBLISHED: migration, Auth hook configuration, production/preview variables. No hosted account or production configuration changed.");
} finally {
	await db.close();
}
