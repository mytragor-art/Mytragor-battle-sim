import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";

const source = await readFile(new URL("../src/account/store.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const module = { exports: {} };
vm.runInNewContext(compiled, { exports: module.exports, crypto, TextEncoder, console });
const { AccountStore, FREE_COSMETICS, checkedNickname, MAX_CLOUD_DECKS } = module.exports;
const avatarContext = { window: {} };
vm.runInNewContext(await readFile(new URL("../public/ui/profileAvatars.js", import.meta.url), "utf8"), avatarContext);
vm.runInNewContext(await readFile(new URL("../public/ui/accessoryCatalog.js", import.meta.url), "utf8"), avatarContext);
const avatarOptions = avatarContext.window.MytragorProfileAvatars;
const accessoryGroups = avatarContext.window.MytragorAccessoryCatalog;
assert.deepEqual(Array.from(accessoryGroups, group => [group.key, group.options.length]), [["playmat", 6], ["sleeve", 5]]);
for (const group of accessoryGroups) {
	assert.equal(new Set(group.options.map(option => option.value)).size, group.options.length);
	for (const option of group.options) {
		if (option.thumb) assert.ok((await readFile(new URL(`../public/${option.thumb}`, import.meta.url))).length > 0, `Existing accessory art: ${option.value}`);
	}
}
assert.equal(avatarOptions.length, 8);
assert.equal(new Set(avatarOptions.map(option => option.id)).size, 8);
for (const option of avatarOptions) {
	assert.ok((await readFile(new URL(`../public${option.img}`, import.meta.url))).length > 0, `Existing avatar art: ${option.id}`);
}
const catalogContext = vm.createContext({
	window: { location: { href: "http://localhost:5173/ui/deckbuilder.html" } },
	console, TextEncoder, TextDecoder, Uint8Array, atob, btoa, URL
});
for (const name of ["cards/cartas.js", "ui/deckShared.js", "ui/deckCode.js", "ui/presetDeckCatalog.js"]) {
	vm.runInContext(await readFile(new URL(`../public/${name}`, import.meta.url), "utf8"), catalogContext);
}
const shared = catalogContext.window.MytragorDeckShared;
for (const preset of catalogContext.window.MytragorPresetDeckCatalog) {
	const deck = shared.decodeDeck(preset.code);
	assert.equal(shared.validateDeck(deck), "", `Preset remains playable: ${preset.label}`);
	assert.ok(shared.validateDeck({ ...deck, cards: deck.cards.slice(1) }), "Draft cannot play");
	assert.ok(shared.validateDeck({ ...deck, cards: Array(40).fill(deck.cards[0]) }), "Copy limit enforced");
	assert.ok(shared.validateDeck({ ...deck, cards: [...deck.cards.slice(1), "Carta inexistente"] }));
	const foreign = catalogContext.window.CARD_DEFS.find(card => card.kind === "ally" && card.filiacao
		&& card.filiacao.toLowerCase() !== "neutra" && card.filiacao !== catalogContext.window.CARD_DEFS.find(leader => leader.kind === "leader" && leader.key === deck.leaderKey).filiacao);
	assert.ok(shared.validateDeck({ ...deck, cards: [...deck.cards.slice(1), foreign.name] }), "Faction restrictions enforced");
}
console.log("PASS Play rules: all four existing presets; drafts, unknown cards, copy limits and faction restrictions.");
const db = new PGlite();
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
try {
	await db.exec(`
		create role anon nologin;
		create role authenticated nologin;
		create schema auth;
		create table auth.users(id uuid primary key);
		create function auth.uid() returns uuid language sql stable as
			$$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
		grant usage on schema public, auth to anon, authenticated;
		grant execute on function auth.uid() to anon, authenticated;
		insert into auth.users values ('${A}'), ('${B}');
	`);
	await db.exec(await readFile(new URL("../../supabase/migrations/202612020001_accounts_decks.sql", import.meta.url), "utf8"));
	await db.exec(await readFile(new URL("../../supabase/migrations/202612020002_cosmetic_inventory.sql", import.meta.url), "utf8"));
	async function asUser(user, sql, params = []) {
		return db.transaction(async tx => {
			await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
			await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user || ""]);
			return tx.query(sql, params);
		});
	}
	await asUser(A, "insert into mytragor_profiles(user_id,nickname) values ($1,'Conta A')", [A]);
	await asUser(B, "insert into mytragor_profiles(user_id,nickname) values ($1,'Conta B')", [B]);
	const privateDeck = await asUser(B, "insert into mytragor_decks(user_id,payload) values ($1,$2) returning id", [B, { cards: [], deckName: "Privado B" }]);
	assert.equal((await asUser(A, "select * from mytragor_profiles where user_id=$1", [B])).rows.length, 0);
	assert.equal((await asUser(A, "select * from mytragor_decks where user_id=$1", [B])).rows.length, 0);
	assert.equal((await asUser(A, "update mytragor_profiles set nickname='invasor' where user_id=$1 returning *", [B])).rows.length, 0);
	assert.equal((await asUser(A, "update mytragor_decks set payload=$1 where user_id=$2 returning *", [{ cards: [] }, B])).rows.length, 0);
	assert.equal((await asUser(A, "delete from mytragor_decks where user_id=$1 returning *", [B])).rows.length, 0);
	await assert.rejects(asUser(A, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [B, { cards: [] }]));
	await assert.rejects(asUser(A, "insert into mytragor_profiles(user_id) values ($1)", [B]));
	await assert.rejects(asUser(null, "select * from mytragor_decks"));
	await assert.rejects(asUser(null, "select * from mytragor_profiles"));
	await assert.rejects(asUser(null, "update mytragor_profiles set nickname='guest'"));
	await assert.rejects(asUser(null, "update mytragor_decks set payload=$1", [{ cards: [] }]));
	await assert.rejects(asUser(null, "delete from mytragor_decks"));
	await assert.rejects(asUser(null, "insert into mytragor_decks(user_id,payload) values ($1,$2)", [A, { cards: [] }]));
	await assert.rejects(asUser(B, "update mytragor_decks set user_id=$1 where id=$2", [A, privateDeck.rows[0].id]));
	await assert.rejects(asUser(B, "update mytragor_profiles set user_id=$1 where user_id=$2", [A, B]));
	await assert.rejects(db.query("update mytragor_decks set user_id=$1 where id=$2", [A, privateDeck.rows[0].id]));
	await assert.rejects(db.query("update mytragor_profiles set user_id=$1 where user_id=$2", [A, B]));
	console.log("PASS PostgreSQL: migration, grants, RLS A/B/guest, immutable ownership (including trigger).");

	let networkFailure = false;
	let responseGate = null;
	const requests = [];
	const users = new Map();
	const jwt = id => `e30.${Buffer.from(JSON.stringify({ sub: id, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.test`;
	const sessionFor = user => ({
		access_token: jwt(user.id), token_type: "bearer", expires_in: 3600, refresh_token: `refresh-${user.id}`, user
	});
	const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
	const allowedColumns = new Set(["id", "user_id", "payload", "version", "import_key", "created_at", "nickname", "avatar"]);
	function column(name) { assert.ok(allowedColumns.has(name), name); return `"${name}"`; }
	const fakeFetch = async (input, init = {}) => {
		const request = new Request(input, init);
		const url = new URL(request.url);
		assert.equal(url.origin, "https://local-test.supabase.co");
		const body = request.method === "GET" ? null : await request.text();
		const values = body ? JSON.parse(body) : null;
		requests.push({ path: url.pathname, method: request.method, query: url.searchParams, body: values });
		if (networkFailure) return jsonResponse({ message: "Offline test", code: "NETWORK_TEST" }, 503);
		if (url.pathname.startsWith("/auth/v1/")) {
			const path = url.pathname.slice("/auth/v1/".length);
			if (path === "signup") {
				const user = { id: A, email: values.email, aud: "authenticated", role: "authenticated", created_at: new Date().toISOString(), confirmed: false };
				users.set(values.email, { user, password: values.password });
				return jsonResponse({ user });
			}
			if (path === "token") {
				if (url.searchParams.get("grant_type") === "refresh_token") {
					return jsonResponse(sessionFor([...users.values()][0].user));
				}
				const entry = users.get(values.email);
				if (!entry || entry.password !== values.password) return jsonResponse({ msg: "Invalid login credentials" }, 400);
				if (!entry.user.confirmed) return jsonResponse({ msg: "Email not confirmed" }, 400);
				return jsonResponse(sessionFor(entry.user));
			}
			if (path === "recover" || path === "resend" || path === "logout") return jsonResponse({});
			if (path === "user") {
				const entry = [...users.values()][0];
				if (values?.password) entry.password = values.password;
				return jsonResponse(entry.user);
			}
			throw new Error(`Unexpected Auth endpoint: ${path}`);
		}
		const table = url.pathname.split("/").pop();
		assert.ok(["mytragor_decks", "mytragor_profiles"].includes(table));
		const token = request.headers.get("authorization")?.replace("Bearer ", "");
		const user = token?.split(".").length === 3 ? JSON.parse(Buffer.from(token.split(".")[1], "base64url")).sub : null;
		const params = [];
		const parameter = value => { params.push(value); return `$${params.length}`; };
		const conditions = [];
		for (const [name, value] of url.searchParams) {
			if (["select", "order", "on_conflict", "columns", "offset", "limit"].includes(name)) continue;
			if (value.startsWith("eq.")) conditions.push(`${column(name)} = ${parameter(value.slice(3))}`);
			else if (value.startsWith("in.(")) {
				const members = value.slice(4, -1).split(",");
				conditions.push(`${column(name)} in (${members.map(parameter).join(",")})`);
			} else throw new Error(`Unexpected filter: ${value}`);
		}
		const where = conditions.length ? ` where ${conditions.join(" and ")}` : "";
		let sql;
		if (request.method === "GET") {
			sql = `select * from ${table}${where}`;
			if (url.searchParams.has("order")) sql += " order by created_at, id";
			if (url.searchParams.has("limit")) sql += ` limit ${parameter(Number(url.searchParams.get("limit")))} offset ${parameter(Number(url.searchParams.get("offset") || 0))}`;
		}
		else if (request.method === "PATCH") sql = `update ${table} set ${Object.entries(values).map(([name, value]) => `${column(name)}=${parameter(value)}`).join(",")}${where} returning *`;
		else if (request.method === "DELETE") sql = `delete from ${table}${where} returning *`;
		else {
			const rows = Array.isArray(values) ? values : [values];
			const columns = Object.keys(rows[0]);
			sql = `insert into ${table} (${columns.map(column).join(",")}) values ${rows.map(row => `(${columns.map(name => parameter(row[name])).join(",")})`).join(",")}`;
			if (url.searchParams.has("on_conflict")) sql += " on conflict (user_id, import_key) do nothing";
			sql += " returning *";
		}
		try {
			const result = await asUser(user, sql, params);
			if (responseGate) { const gate = responseGate; responseGate = null; await gate; }
			const single = request.headers.get("accept")?.includes("application/vnd.pgrst.object+json");
			if (single && result.rows.length !== 1) return jsonResponse({ code: "PGRST116", message: "Expected one row", details: `${result.rows.length} rows` }, 406);
			return jsonResponse(single ? result.rows[0] : result.rows);
		} catch (error) {
			return jsonResponse({ code: error.code || "TEST", message: error.message }, 400);
		}
	};
	const clientFor = user => createClient("https://local-test.supabase.co", "sb_publishable_test", {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
		global: { fetch: fakeFetch, headers: { Authorization: `Bearer ${jwt(user)}` } }
	});
	const storageData = new Map();
	const storage = {
		getItem: name => storageData.get(name) ?? null,
		setItem: (name, value) => storageData.set(name, value),
		removeItem: name => storageData.delete(name)
	};
	const original = [
		{ deckId: "legacy-one", deckName: "Rascunho", leader: "", cards: [], tags: ["teste"], accessories: { sleeve: "sleeve-arcano", playmat: "no-playmat" } },
		{ deckId: "legacy-two", deckName: "Mesmo nome", leader: "Valbrak", cards: ["Manto de Couro"], fragImg: "../fragments/test.png" }
	];
	storage.setItem("mytragor_decks", JSON.stringify(original));
	storage.setItem("mytragor_play_deck", JSON.stringify(original[1]));
	const originalBytes = storage.getItem("mytragor_decks");
	const reported = [];
	const store = new AccountStore(clientFor(A), storage, () => {}, error => reported.push(error));
	store.setUser(A);
	assert.equal(store.readDecks().length, 0, "Never silently merge guest decks");
	assert.equal(await store.importLocal(), 2);
	assert.equal(await store.importLocal(), 2);
	let decks = await store.list();
	assert.equal(decks.length, 2, "Repeated import is idempotent");
	assert.deepEqual(JSON.parse(JSON.stringify(decks.find(deck => deck.deckName === "Rascunho").accessories)), original[0].accessories);
	assert.equal(decks.find(deck => deck.deckName === "Mesmo nome").fragImg, original[1].fragImg);
	assert.equal(storage.getItem("mytragor_decks"), originalBytes);
	const stale = decks.find(deck => deck.deckName === "Rascunho");
	const edited = await store.save({ ...stale, deckName: "Editado" }, A);
	assert.equal(edited._version, stale._version + 1);
	await assert.rejects(store.save({ ...stale, deckName: "Conflito" }, A), /Conflito/);
	await assert.rejects(store.remove(stale), /Conflito/);
	await store.remove(edited);
	assert.equal((await store.list()).length, 1);
	const created = await store.save({ deckName: "Novo rascunho", cards: [], leader: "" }, A);
	assert.equal(created._owner, A);
	await store.loadProfile();
	assert.equal(store.profile.nickname, "Conta A");
	await store.saveProfile("Novo apelido", "chosen:valbrak");
	const otherDevice = new AccountStore(clientFor(A), storage, () => {}, error => reported.push(error));
	otherDevice.setUser(A);
	assert.equal((await otherDevice.list()).length, 2, "Other device retrieves remote decks");
	await otherDevice.loadProfile();
	assert.equal(otherDevice.profile.nickname, "Novo apelido");
	await store.saveProfile("Perfil recente", "");
	await assert.rejects(otherDevice.saveProfile("Perfil antigo", ""), /perfil mudou/);
	for (const avatar of avatarOptions) {
		await store.saveProfile("Perfil recente", avatar.id);
		await otherDevice.loadProfile();
		assert.equal(otherDevice.profile.avatar, avatar.id, "Every existing free avatar persists and reloads");
	}
	await store.saveProfile("Perfil recente", "");
	await otherDevice.loadProfile();
	assert.equal(otherDevice.profile.avatar, "", "The account can explicitly remove its avatar");
	const cacheA = storage.getItem(store.key("mytragor_decks"));
	store.setUser(B);
	assert.equal(store.profile, null);
	assert.equal(store.readDecks().length, 0);
	await assert.rejects(store.save(created, A), /conta mudou/);
	await assert.rejects(store.remove(created), /conta correta/);
	assert.notEqual(store.key("mytragor_deck_edit_draft"), `mytragor.account.${A}.mytragor_deck_edit_draft`);
	store.setUser(null);
	assert.equal(store.readDecks().length, 2, "Guest originals survive logout");
	store.setUser(A);
	networkFailure = true;
	await assert.rejects(store.list());
	await assert.rejects(store.loadProfile(), "Current-account profile network errors remain explicit");
	await assert.rejects(store.save({ ...created, deckName: "Nao confirmado" }, A));
	await assert.rejects(store.importLocal());
	assert.equal(storage.getItem("mytragor_decks"), originalBytes);
	assert.equal(storage.getItem(store.key("mytragor_decks")), cacheA);
	networkFailure = false;
	let releaseProfile;
	responseGate = new Promise(resolve => { releaseProfile = resolve; });
	const pendingProfile = store.loadProfile();
	await new Promise(resolve => setTimeout(resolve, 50));
	store.setUser(B);
	const profileNameB = storage.getItem(store.key("mytragor.displayName"));
	releaseProfile();
	assert.equal(await pendingProfile, null, "A profile read completed after account switch is cancelled");
	assert.equal(store.profile, null, "Late profile A cannot populate account B");
	assert.equal(storage.getItem(store.key("mytragor.displayName")), profileNameB, "Late A nickname cannot overwrite B cache");
	store.setUser(A);
	let release;
	responseGate = new Promise(resolve => { release = resolve; });
	const pending = store.list();
	await new Promise(resolve => setTimeout(resolve, 50));
	store.setUser(B);
	release();
	await assert.rejects(pending, /conta mudou/);
	assert.equal(store.readDecks().length, 0, "Late A response cannot fill B cache");
	store.setUser(A);
	storage.setItem("mytragor_decks", "{broken");
	await assert.rejects(store.importLocal());
	assert.equal(storage.getItem("mytragor_decks"), "{broken", "Malformed originals are not replaced");
	storage.setItem("mytragor_decks", originalBytes);
	await asUser(B, `insert into mytragor_decks(user_id,payload)
		select $1, jsonb_build_object('cards','[]'::jsonb,'deckName','Page ' || n)
		from generate_series(1,201) as n`, [B]);
	const paginatedStore = new AccountStore(clientFor(B), storage, () => {}, error => reported.push(error));
	paginatedStore.setUser(B);
	assert.equal((await paginatedStore.list()).length, 202, "Remote pagination does not truncate decks");
	const many = Array.from({ length: 55 }, (_, index) => ({ deckId: `batch-${index}`, cards: [], deckName: `Batch ${index}` }));
	storage.setItem("mytragor_decks", JSON.stringify(many));
	storage.removeItem("mytragor_play_deck");
	await assert.rejects(store.importLocal(), /limite de 15/);
	assert.equal((await store.list()).length, 2, "Over-limit import does not partially import");
	assert.equal(storage.getItem("mytragor_decks"), JSON.stringify(many));
	storage.setItem("mytragor_decks", JSON.stringify(many.slice(0, 13)));
	assert.equal(await store.importLocal(), 13);
	assert.equal(await store.importLocal(), 13);
	assert.equal((await store.list()).length, 15, "Import fills the cloud quota and stays idempotent at the limit");
	storage.setItem("mytragor_decks", originalBytes);
	storage.setItem("mytragor_play_deck", JSON.stringify(original[1]));
	assert.equal(reported.length, 0);
	console.log("PASS Store + real SDK + PostgreSQL: drafts, CRUD, versions, profile conflict, other device, account switch/race, import idempotency, network/malformed-data preservation.");
	store.setUser(null);
	storage.setItem("mytragor_decks", JSON.stringify([{ deckName: "Legado sem ID", cards: [], leader: "" }]));
	const legacy = store.readDecks()[0];
	const localSaved = await store.save({ ...legacy, deckName: "Legado editado" }, null);
	assert.equal(JSON.parse(storage.getItem("mytragor_decks")).length, 1, "Editing a legacy deck does not duplicate it");
	await assert.rejects(store.save({ ...legacy, deckName: "Desatualizado" }, null), /Conflito local/);
	await store.remove(localSaved);
	assert.equal(JSON.parse(storage.getItem("mytragor_decks")).length, 0);
	for (let i = 0; i < 16; i++) await store.save({ deckId: `guest-${i}`, cards: [] }, null);
	assert.equal(store.readDecks().length, 16, "The 15-deck cloud quota never limits guest decks");
	storage.setItem("mytragor_decks", originalBytes);
	console.log("PASS Guest: legacy decks without IDs can be edited/deleted, stale local edits are rejected.");

	const auth = createClient("https://local-test.supabase.co", "sb_publishable_test", {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
		global: { fetch: fakeFetch }
	}).auth;
	const redirect = "http://localhost:5173/account.html";
	const credentials = { email: "local-test@example.invalid", password: "local-test-password" };
	const signup = await auth.signUp({ ...credentials, options: { emailRedirectTo: redirect } });
	assert.equal(signup.error, null);
	assert.equal(signup.data.session, null);
	assert.equal(requests.find(request => request.path.endsWith("/signup")).query.get("redirect_to"), redirect);
	assert.ok((await auth.signInWithPassword(credentials)).error, "Unconfirmed email cannot log in");
	users.get(credentials.email).user.confirmed = true;
	const login = await auth.signInWithPassword(credentials);
	assert.equal(login.error, null);
	assert.equal(login.data.session.user.id, A);
	assert.equal((await auth.getSession()).data.session.user.id, A);
	assert.equal((await auth.refreshSession()).error, null);
	assert.equal((await auth.resetPasswordForEmail(credentials.email, { redirectTo: redirect })).error, null);
	assert.equal(requests.find(request => request.path.endsWith("/recover")).query.get("redirect_to"), redirect);
	assert.equal((await auth.updateUser({ password: "updated-test-password" })).error, null);
	assert.equal((await auth.signOut({ scope: "local" })).error, null);
	assert.equal((await auth.getSession()).data.session, null);
	assert.equal((await auth.signInWithPassword({ ...credentials, password: "updated-test-password" })).error, null);
	await auth.signOut({ scope: "local" });
	console.log("PASS Auth SDK contract (mock email/HTTP): signup, confirmation gate, login, session, refresh, reset, new password, logout.");
	const accountSource = await readFile(new URL("../src/account.ts", import.meta.url), "utf8");
	const accountCompiled = ts.transpileModule(accountSource.replaceAll("import.meta.env", "__env"), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
	}).outputText;
	async function accountPage(action, { signedIn = false, recoveringPassword = false, loginError = null, switchDuringProfileRead = false, hasAccountRoot = true, pagePath = "/account.html", initialAvatar = "chosen:valbrak", selectedAvatar = "chosen:katsu", profileSaveError = null, changeBeforeProfileSave = false, inventoryItems = FREE_COSMETICS, inventoryError = null, releaseEnabled = true, signupNickname = " Novo Jogador " } = {}) {
		const elements = new Map();
		const redirects = [];
		const errors = [];
		const links = [];
		const savedProfiles = [];
		const signups = [];
		const listeners = new Map();
		const browserWindow = {
			dispatchEvent(event) { for (const listener of listeners.get(event.type) || []) listener(event); },
			addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) || []), listener]); },
			MytragorProfileAvatars: avatarOptions, MytragorAccessoryCatalog: accessoryGroups
		};
		const element = id => {
			if (!elements.has(id)) elements.set(id, {
				hidden: false, value: "", textContent: "", innerHTML: "",
				attributes: {},
				open: false,
				showModal() { this.open = true; },
				close() { this.open = false; },
				setAttribute(name, value) { this.attributes[name] = String(value); },
				removeAttribute(name) { delete this.attributes[name]; },
				querySelectorAll: () => [], querySelector: () => null, reset() {}
			});
			return elements.get(id);
		};
		const runtime = {
			checkedNickname,
			MAX_CLOUD_DECKS,
			accountReady: Promise.resolve(),
			hasAccountSession: () => signedIn,
			accountsRelease: {
				state: { enabled: releaseEnabled, public_enabled: releaseEnabled },
				refresh: async () => {},
				require: async () => { if (!releaseEnabled) throw new Error("Ainda nao liberado."); }
			},
			releaseMessage: () => releaseEnabled ? "Liberado" : "Lancamento previsto: 20/12/2026, 10:00 (Brasilia). Continue como visitante.",
			reportAccountError: error => errors.push(error),
			recoveringPassword,
			completePasswordRecovery() { runtime.recoveringPassword = false; },
			accountStore: {
				userId: signedIn ? A : null,
				profile: { nickname: "Teste", avatar: initialAvatar },
				assertUser(owner) { if (owner !== this.userId) throw new Error("A conta mudou."); },
				loadProfile: async () => {
					if (switchDuringProfileRead) {
						runtime.accountStore.userId = B;
						element("nickname").value = "Perfil B atual";
					}
					return { nickname: "Teste", avatar: initialAvatar };
				},
				saveProfile: async (nickname, avatar) => {
					if (profileSaveError) throw profileSaveError;
					savedProfiles.push({ nickname, avatar });
					runtime.accountStore.profile = { nickname, avatar };
				},
				localImportCandidates: () => [],
				loadInventory: async () => {
					if (inventoryError) throw inventoryError;
					return Array.from(inventoryItems);
				}
			},
			supabase: { auth: {
				getSession: async () => ({ data: { session: signedIn ? { user: { email: "test@example.invalid" } } : null }, error: null }),
				signInWithPassword: async () => ({ error: loginError }),
				signUp: async options => { signups.push(options); return { error: null }; },
				resetPasswordForEmail: async () => ({ error: null }),
				resend: async () => ({ error: null }),
				updateUser: async () => ({ error: null })
			} }
		};
		vm.runInNewContext(accountCompiled, {
			exports: {}, require: () => runtime, __env: {}, URL, URLSearchParams, Event,
			console: { error: (...args) => errors.push(args) },
			document: {
				getElementById: id => id === "account-root" && !hasAccountRoot ? null : element(id),
				createElement: () => ({ style: {} }),
				body: { appendChild: link => links.push(link) }
			},
			window: browserWindow,
			location: { origin: "http://localhost:5173", pathname: pagePath, hash: "", search: "", assign: path => redirects.push(path) }
		});
		await new Promise(setImmediate);
		element("email").value = "test@example.invalid";
		element("password").value = "test-password";
		element("signup-nickname").value = signupNickname;
		if (action === "profile") {
			if (selectedAvatar !== null) {
				element("inventory-avatar-open").onclick();
				const index = selectedAvatar ? avatarOptions.findIndex(option => option.id === selectedAvatar) + 1 : 0;
				element(`avatar-option-${index}`).onclick();
			}
			element("nickname").value = "Meu perfil";
			if (changeBeforeProfileSave) runtime.accountStore.userId = B;
			element("profile-form").onsubmit({ preventDefault() {} });
		} else if (action === "new-password") {
			element("new-password").value = element("confirm-password").value = "new-test-password";
			element("password-form").onsubmit({ preventDefault() {} });
		} else if (action) {
			element("auth-form").onsubmit({ preventDefault() {}, submitter: { value: action } });
		}
		await new Promise(setImmediate);
		return { redirects, elements, errors, links, savedProfiles, signups, browserWindow, runtime, bridgeInitialized: Boolean(browserWindow.MytragorAccount) };
	}
	assert.deepEqual((await accountPage("login")).redirects, ["/index.html"], "Successful login opens the simulator");
	const scheduled = await accountPage(null, { releaseEnabled: false });
	assert.equal(scheduled.elements.get("auth-form").hidden, true);
	assert.equal(scheduled.elements.get("early-access").hidden, false);
	assert.match(scheduled.elements.get("account-status").textContent, /20\/12\/2026/);
	const homeGuest = await accountPage(null, { hasAccountRoot: false, pagePath: "/" });
	assert.equal(homeGuest.links[0].textContent, "Conta / Entrar");
	homeGuest.runtime.accountsRelease.state = null;
	homeGuest.browserWindow.dispatchEvent({ type: "mytragor:release-change" });
	assert.equal(homeGuest.links[0].textContent, "Contas indisponíveis");
	homeGuest.runtime.supabase = null;
	homeGuest.browserWindow.dispatchEvent({ type: "mytragor:release-change" });
	assert.equal(homeGuest.links[0].textContent, "Modo visitante");
	assert.deepEqual((await accountPage("signup", { releaseEnabled: false })).redirects, []);
	assert.equal((await accountPage("signup")).signups[0].options.data.nickname, "Novo Jogador");
	const emptyNickname = await accountPage("signup", { signupNickname: "   " });
	assert.equal(emptyNickname.signups.length, 0);
	assert.match(emptyNickname.elements.get("account-status").textContent, /apelido de 1 a 18/);
	assert.deepEqual((await accountPage("login", { releaseEnabled: false })).redirects, [], "A successful Auth response alone cannot bypass the release gate");
	const failedLogin = await accountPage("login", { loginError: { message: "Invalid login credentials" } });
	assert.deepEqual(failedLogin.redirects, [], "Failed login stays on the account page");
	assert.equal(failedLogin.elements.get("account-status").textContent, "E-mail ou senha incorretos.");
	assert.equal(failedLogin.errors.length, 1, "Login errors remain explicit");
	assert.deepEqual((await accountPage(null, { signedIn: true })).redirects, [], "Restoring a session keeps account management accessible");
	const switchedProfile = await accountPage(null, { signedIn: true, switchDuringProfileRead: true });
	assert.equal(switchedProfile.elements.get("nickname").value, "Perfil B atual", "An obsolete account render cannot overwrite the new account's nickname");
	const recoveryPage = await accountPage(null, { signedIn: true, recoveringPassword: true });
	assert.deepEqual(recoveryPage.redirects, [], "Recovery callback must not redirect before defining the password");
	assert.equal(recoveryPage.elements.get("password-form").hidden, false);
	for (const action of ["signup", "reset", "resend", "new-password"]) {
		assert.deepEqual((await accountPage(action, { signedIn: action === "new-password", recoveringPassword: action === "new-password" })).redirects, [], `${action} preserves its current flow`);
	}
	for (const pagePath of ["/", "/lobby.html", "/solo-lobby.html"]) {
		const guest = await accountPage(null, { hasAccountRoot: false, pagePath, releaseEnabled: false });
		const notice = guest.elements.get("guest-play-notice");
		assert.equal(notice.hidden, true);
		guest.runtime.accountsRelease.state = { enabled: true, public_enabled: true };
		guest.browserWindow.dispatchEvent({ type: "mytragor:release-change" });
		assert.equal(notice.hidden, false);
		assert.match(notice.innerHTML, /href="\/account.html"/);
		guest.runtime.accountStore.userId = "player";
		guest.browserWindow.dispatchEvent({ type: "mytragor:account-change" });
		assert.equal(notice.hidden, true);
	}
	for (const pagePath of ["/", "/index.html"]) {
		const home = await accountPage(null, { signedIn: true, hasAccountRoot: false, pagePath });
		assert.equal(home.links.length, 1, "Home shows one account link");
		assert.equal(home.links[0].href, "/account.html");
		assert.equal(home.links[0].textContent, "Minha conta");
	}
	for (const pagePath of ["/lobby.html", "/solo-lobby.html", "/game.html", "/manual.html", "/stats.html", "/ui/deckbuilder.html", "/ui/decks_salvos.html"]) {
		const page = await accountPage(null, { hasAccountRoot: false, pagePath });
		assert.equal(page.links.length, 0, `No account shortcut on ${pagePath}`);
		assert.equal(page.bridgeInitialized, true, "Account integration remains available without the shortcut");
	}
	for (const avatar of avatarOptions) {
		const selected = await accountPage("profile", { signedIn: true, selectedAvatar: avatar.id });
		assert.deepEqual(selected.savedProfiles, [{ nickname: "Meu perfil", avatar: avatar.id }]);
		assert.equal(selected.elements.get("avatar-preview").src, avatar.img);
		assert.equal(selected.elements.get(`avatar-option-${avatarOptions.indexOf(avatar) + 1}`).attributes["aria-pressed"], "true");
		const restored = await accountPage(null, { signedIn: true, initialAvatar: avatar.id });
		assert.equal(restored.elements.get("avatar-value").value, avatar.id, "The saved avatar is selected after restoring the profile");
	}
	const removedAvatar = await accountPage("profile", { signedIn: true, selectedAvatar: "" });
	assert.equal(removedAvatar.savedProfiles[0].avatar, "");
	assert.equal(removedAvatar.elements.get("avatar-preview").hidden, true);
	const unchangedAvatar = await accountPage("profile", { signedIn: true, selectedAvatar: null });
	assert.equal(unchangedAvatar.savedProfiles[0].avatar, "chosen:valbrak", "Saving only nickname preserves the current icon");
	const unknownAvatar = await accountPage("profile", { signedIn: true, initialAvatar: "legacy:custom", selectedAvatar: null });
	assert.equal(unknownAvatar.savedProfiles[0].avatar, "legacy:custom", "An unrecognized existing icon is not silently removed");
	const failedProfile = await accountPage("profile", { signedIn: true, profileSaveError: new Error("Failed to fetch") });
	assert.equal(failedProfile.savedProfiles.length, 0);
	assert.equal(failedProfile.errors.length, 1);
	assert.ok(failedProfile.elements.get("account-status").textContent.includes("Sem conexao"));
	const changedProfileOwner = await accountPage("profile", { signedIn: true, changeBeforeProfileSave: true });
	assert.equal(changedProfileOwner.savedProfiles.length, 0, "A profile form opened as A cannot write its fields into B");
	assert.equal(changedProfileOwner.errors.length, 1);
	const inventoryPage = await accountPage(null, { signedIn: true });
	const inventoryElement = id => inventoryPage.elements.get(id);
	assert.equal(inventoryElement("inventory-dialog").open, false, "Inventory starts closed");
	for (const key of ["icons", "playmat", "sleeve"]) {
		inventoryElement(`inventory-open-${key}`).onclick();
		assert.equal(inventoryElement("inventory-dialog").open, true);
		for (const other of ["icons", "playmat", "sleeve"]) {
			assert.equal(inventoryElement(`inventory-category-${other}`).hidden, other !== key, "Only the opened category is shown");
		}
		inventoryElement("inventory-close").onclick();
		assert.equal(inventoryElement("inventory-dialog").open, false);
	}
	inventoryElement("inventory-avatar-open").onclick();
	assert.equal(inventoryElement("inventory-category-icons").hidden, false, "Profile icon opens the icon category");
	inventoryElement("inventory-dialog").onkeydown({ key: "Enter", preventDefault: () => assert.fail("Other keys keep their default behavior") });
	assert.equal(inventoryElement("inventory-dialog").open, true);
	let escapePrevented = false;
	inventoryElement("inventory-dialog").onkeydown({ key: "Escape", preventDefault: () => { escapePrevented = true; } });
	assert.equal(escapePrevented, true);
	assert.equal(inventoryElement("inventory-dialog").open, false, "Escape explicitly closes the inventory");
	inventoryElement("inventory-avatar-open").onclick();
	const beforeSwitch = inventoryElement("avatar-value").value;
	inventoryPage.runtime.accountStore.userId = B;
	inventoryElement("avatar-option-2").onclick();
	assert.equal(inventoryElement("avatar-value").value, beforeSwitch, "A selection opened as A cannot be applied as B");
	assert.equal(inventoryElement("inventory-dialog").open, false);
	inventoryPage.runtime.accountStore.userId = A;
	inventoryElement("inventory-avatar-open").onclick();
	inventoryPage.runtime.accountStore.userId = B;
	inventoryPage.browserWindow.dispatchEvent(new Event("mytragor:account-change"));
	assert.equal(inventoryElement("inventory-dialog").open, false, "Changing accounts closes the private inventory immediately");
	await new Promise(setImmediate);
	assert.equal(inventoryPage.savedProfiles.length, 0, "Opening, browsing and closing inventory never saves a profile");
	const restrictedInventory = await accountPage(null, { signedIn: true, inventoryItems: FREE_COSMETICS.filter(item => item.item_id !== "chosen:katsu" && item.item_id !== "sleeve-arcano") });
	assert.equal(restrictedInventory.elements.get("avatar-option-2").hidden, true, "Unowned icons are hidden");
	assert.equal(restrictedInventory.elements.get("inventory-item-sleeve-1").hidden, true, "Unowned sleeves are hidden");
	restrictedInventory.elements.get("inventory-avatar-open").onclick();
	restrictedInventory.elements.get("avatar-option-2").onclick();
	assert.equal(restrictedInventory.elements.get("avatar-value").value, "chosen:valbrak", "A synthetic click cannot select a hidden unowned icon");
	assert.equal(restrictedInventory.errors.length, 1);
	const failedInventory = await accountPage(null, { signedIn: true, inventoryError: new Error("Inventario offline") });
	assert.ok(failedInventory.elements.get("account-status").textContent.includes("Inventario offline"));
	assert.equal(failedInventory.elements.get("profile-fields").disabled, true, "No permissive fallback after inventory errors");
	console.log("PASS Inventory: closed by default, one category at a time, Escape closes, all existing items available, profile-owner guard.");
	console.log("PASS Profile icons: all eight free choices, preview, selection, persistence, removal, reload, failure and account-owner guard.");
	console.log("PASS Account page: login redirects to simulator; errors, account management and password recovery stay on page.");
	console.log("NOT TESTED: hosted Supabase, actual confirmation/recovery emails, SMTP, production redirects.");
} finally {
	await db.close();
}
