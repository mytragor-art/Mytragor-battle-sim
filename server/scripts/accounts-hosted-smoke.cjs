const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");

async function run({ url, publishable, secret }) {
	assert.equal(url, "https://vuxldhzbcszujeupaznu.supabase.co", "Explicitly authorized Sao Paulo project only");
	assert.ok(publishable?.startsWith("sb_publishable_") && secret?.startsWith("sb_secret_"), "Backend credentials required");
	const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
	const users = [];
	const results = [];
	const password = randomUUID() + "X9!";
	async function request(path, { method = "GET", body, token, admin = false, prefer } = {}) {
		const headers = { apikey: admin ? secret : publishable, "Content-Type": "application/json" };
		if (token) headers.Authorization = `Bearer ${token}`;
		if (prefer) headers.Prefer = prefer;
		const response = await fetch(url + path, {
			method, headers, body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(20000)
		});
		const text = await response.text();
		const data = text ? JSON.parse(text) : null;
		return { status: response.status, data };
	}
	function success(response) {
		assert.ok(response.status >= 200 && response.status < 300,
			`HTTP ${response.status}: ${response.data?.message || response.data?.msg || response.data?.error_description || response.data?.error || "request rejected"}`);
		return response.data;
	}
	const snapshot = async () => {
		const decks = success(await request("/rest/v1/mytragor_decks?select=*&order=id", { admin: true }));
		return { decks: decks.length,
			checksum: createHash("sha256").update(JSON.stringify(decks)).digest("hex") };
	};
	const baseline = await snapshot();
	let failure;
	try {
		const release = success(await request("/rest/v1/rpc/mytragor_feature_status", { method: "POST", body: { p_feature_id: "accounts_and_decks" } }));
		assert.equal(release[0].public_enabled, false, "Never run this probe against an open public launch");
		assert.equal(new Date(release[0].starts_at).toISOString(), "2026-12-20T13:00:00.000Z");
		const blocked = await request("/auth/v1/signup", { method: "POST",
			body: { email: `public-${suffix}@example.invalid`, password, data: { nickname: `Pub${suffix}` } } });
		assert.equal(blocked.status, 403);
		assert.match(blocked.data.msg || blocked.data.message, /ainda nao liberado/);
		results.push("public_signup_blocked_by_real_auth_hook");
		for (const seat of ["A", "B"]) {
			const email = `deploy-${seat.toLowerCase()}-${suffix}@example.invalid`;
			const nickname = `MT${seat}${suffix}`;
			const user = success(await request("/auth/v1/admin/users", { method: "POST", admin: true,
				body: { email, password, email_confirm: true, user_metadata: { nickname } } }));
			assert.ok(typeof user.id === "string" && /^[0-9a-f-]{36}$/i.test(user.id));
			users.push({ id: user.id, email, nickname });
		}
		const [a, b] = users;
		const login = user => request("/auth/v1/token?grant_type=password", { method: "POST", body: { email: user.email, password } });
		assert.equal((await login(a)).status, 403);
		success(await request("/rest/v1/mytragor_feature_early_access", { method: "POST", admin: true,
			body: { feature_id: "accounts_and_decks", user_id: a.id } }));
		const authA = success(await login(a));
		assert.ok(authA.access_token && authA.refresh_token);
		assert.equal((await login(b)).status, 403);
		const renewed = success(await request("/auth/v1/token?grant_type=refresh_token", {
			method: "POST", body: { refresh_token: authA.refresh_token } }));
		a.token = renewed.access_token;
		success(await request("/rest/v1/mytragor_feature_early_access", { method: "POST", admin: true,
			body: { feature_id: "accounts_and_decks", user_id: b.id } }));
		b.token = success(await login(b)).access_token;
		results.push("real_login_refresh_and_server_early_access");
		for (const user of users) {
			const profile = success(await request(`/rest/v1/mytragor_profiles?user_id=eq.${user.id}`, { token: user.token }));
			assert.equal(profile.length, 1);
			assert.equal(profile[0].nickname, user.nickname, "Nickname reserved in the Auth transaction");
		}
		const collision = await request(`/rest/v1/mytragor_profiles?user_id=eq.${b.id}`, {
			method: "PATCH", token: b.token, body: { nickname: ` ${a.nickname.toLowerCase()} ` } });
		assert.equal(collision.status, 409);
		assert.equal(collision.data.code, "23505");
		results.push("real_signup_profile_trigger_and_unique_nicknames");
		const insert = (user, importKey) => request("/rest/v1/mytragor_decks", {
			method: "POST", token: user.token, prefer: "return=representation",
			body: { user_id: user.id, payload: { cards: [], deckName: `Deployment test ${suffix}` }, ...(importKey ? { import_key: importKey } : {}) }
		});
		const first = success(await insert(a))[0];
		success(await insert(b));
		assert.deepEqual(success(await request(`/rest/v1/mytragor_decks?id=eq.${first.id}`, { token: b.token })), []);
		assert.deepEqual(success(await request(`/rest/v1/mytragor_decks?id=eq.${first.id}`, {
			method: "PATCH", token: b.token, prefer: "return=representation", body: { payload: { cards: [], deckName: "forbidden" } }
		})), []);
		assert.ok((await request("/rest/v1/mytragor_decks?select=id")).status >= 400);
		assert.ok((await request("/rest/v1/mytragor_profiles?select=user_id")).status >= 400);
		for (let i = 0; i < 13; i++) success(await insert(a));
		const race = await Promise.all([insert(a), insert(a)]);
		assert.deepEqual(race.map(r => r.status).sort(), [201, 400]);
		assert.equal(race.find(r => r.status === 400).data.code, "23514");
		assert.equal(success(await request("/rest/v1/mytragor_decks?select=id", { token: a.token })).length, 15);
		success(await request(`/rest/v1/mytragor_decks?id=eq.${first.id}`, {
			method: "PATCH", token: a.token, body: { payload: { cards: [], deckName: "Edited at quota" } }
		}));
		success(await request(`/rest/v1/mytragor_decks?id=eq.${first.id}`, { method: "DELETE", token: a.token }));
		success(await insert(a, `test:${suffix}`));
		success(await request("/rest/v1/mytragor_decks?on_conflict=user_id,import_key", {
			method: "POST", token: a.token, prefer: "resolution=ignore-duplicates",
			body: { user_id: a.id, import_key: `test:${suffix}`, payload: { cards: [] } }
		}));
		assert.equal(success(await request("/rest/v1/mytragor_decks?select=id", { token: a.token })).length, 15);
		results.push("real_ab_guest_rls_and_15_deck_cross_connection_race");
		const { statisticsCatalog } = require("../dist/utils/matchStatistics");
		success(await request("/rest/v1/rpc/mytragor_stats_sync_catalog", {
			method: "POST", admin: true, body: { p_catalog: statisticsCatalog() }
		}));
		assert.ok((await request("/rest/v1/mytragor_stats_matches?select=id", { token: a.token })).status >= 400);
		assert.ok((await request("/rest/v1/rpc/mytragor_stats_record", {
			method: "POST", token: a.token, body: { p_match: {} }
		})).status >= 400);
		const publicStats = success(await request("/rest/v1/rpc/mytragor_public_usage_stats", {
			method: "POST", body: { p_mode: "all", p_days: 30 }
		}));
		assert.ok(!("decks" in publicStats));
		for (const rows of [publicStats.leaders, publicStats.cards, publicStats.cardsByPlays]) {
			assert.ok(rows.length <= 10);
			rows.forEach(row => assert.deepEqual(Object.keys(row), ["name"]));
		}
		success(await request(`/rest/v1/mytragor_feature_early_access?user_id=eq.${a.id}&feature_id=eq.accounts_and_decks`, { method: "DELETE", admin: true }));
		assert.deepEqual(success(await request("/rest/v1/mytragor_decks?select=id", { token: a.token })), [], "Old JWT loses data access after revocation");
		assert.equal((await login(a)).status, 403);
		results.push("real_stats_privacy_and_revocation_with_old_jwt");
	} catch (error) {
		failure = error;
	} finally {
		for (const user of users) {
			try { success(await request(`/auth/v1/admin/users/${user.id}`, { method: "DELETE", admin: true })); }
			catch (error) { failure = new AggregateError([...(failure ? [failure] : []), error], "Temporary test account cleanup failed"); }
		}
	}
	const after = await snapshot();
	assert.deepEqual(after, baseline, "Original decks must be identical after cleanup");
	if (failure) throw failure;
	return { passed: results, existingDecksUnchanged: true,
		existingDecks: after.decks, temporaryAccountsRemoved: users.length, noEmailSent: true };
}
module.exports = { run };
if (require.main === module) {
	if (process.env.MYTRAGOR_HOSTED_SMOKE_PROJECT !== "vuxldhzbcszujeupaznu") {
		console.error("Opt-in required: MYTRAGOR_HOSTED_SMOKE_PROJECT=vuxldhzbcszujeupaznu; backend credentials only.");
		process.exitCode = 1;
	} else {
		run({ url: process.env.SUPABASE_URL, publishable: process.env.SUPABASE_PUBLISHABLE_KEY, secret: process.env.SUPABASE_STATS_SECRET_KEY })
			.then(result => console.log(JSON.stringify(result)))
			.catch(error => { console.error(error.message); process.exitCode = 1; });
	}
}
