import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const A = randomUUID(), B = randomUUID(), LEGACY = randomUUID();
async function asRole(role, sql, params = [], user = A) {
	return db.transaction(async tx => {
		assert.ok(["anon", "authenticated", "supabase_auth_admin"].includes(role));
		await tx.exec(`set local role ${role}`);
		await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [role === "authenticated" ? user : ""]);
		return tx.query(sql, params);
	});
}
const hook = async nickname => (await asRole("supabase_auth_admin",
	"select mytragor_before_user_created($1::jsonb) as result",
	[JSON.stringify({ user: { user_metadata: nickname === undefined ? {} : { nickname } } })])).rows[0].result;
try {
	await db.exec(`
		create role anon nologin; create role authenticated nologin;
		create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
		create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
		create function auth.uid() returns uuid language sql stable as
			$$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
		grant usage on schema public,auth to anon,authenticated,service_role;
		grant execute on function auth.uid() to anon,authenticated,service_role;
		insert into auth.users(id) values ('${A}'),('${B}'),('${LEGACY}');
	`);
	const migrations = new URL("../../supabase/migrations/", import.meta.url);
	for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
		if (name === "202612040002_account_limits.sql") {
			await db.query("insert into mytragor_decks(user_id,payload) select $1,'{\"cards\":[]}' from generate_series(1,16)", [LEGACY]);
		}
		await db.exec(await readFile(new URL(name, migrations), "utf8"));
	}
	await db.exec("update mytragor_feature_releases set starts_at=statement_timestamp()+interval '1 day' where id='accounts_and_decks'");
	assert.equal((await hook("Novo")).error.http_code, 403, "Signup stays closed before launch");
	await db.exec("update mytragor_feature_releases set control='forced_on' where id='accounts_and_decks'");
	for (const value of [undefined, "", "   ", "\u0301", "x".repeat(19), 123]) {
		assert.equal((await hook(value)).error.http_code, 400);
	}
	assert.deepEqual(await hook("João"), {});
	const signedUp = randomUUID();
	await db.query("insert into auth.users(id,raw_user_meta_data) values ($1,$2)", [signedUp, { nickname: " João " }]);
	assert.equal((await db.query("select nickname from mytragor_profiles where user_id=$1", [signedUp])).rows[0].nickname, "João");
	for (const value of ["joao", " JOÃO ", "Joa\u0303o"]) {
		assert.equal((await hook(value)).error.http_code, 409);
		const rejected = randomUUID();
		await assert.rejects(db.query("insert into auth.users(id,raw_user_meta_data) values ($1,$2)", [rejected, { nickname: value }]), /mytragor_profiles_nickname_unique/);
		assert.equal((await db.query("select count(*)::int as n from auth.users where id=$1", [rejected])).rows[0].n, 0, "Duplicate cannot leave a partial Auth account");
	}
	const noNickname = randomUUID();
	await assert.rejects(db.query("insert into auth.users(id) values ($1)", [noNickname]), /apelido/);
	await asRole("authenticated", "insert into mytragor_profiles(user_id,nickname) values ($1,'Outro')", [A]);
	await assert.rejects(asRole("authenticated", "update mytragor_profiles set nickname='JOAO' where user_id=$1", [A]), /nickname_unique/);
	await assert.rejects(asRole("authenticated", "update mytragor_profiles set nickname='' where user_id=$1", [A]), /apelido/);
	await asRole("authenticated", "update mytragor_profiles set nickname='OUTRO' where user_id=$1", [A]);
	await asRole("authenticated", "insert into mytragor_profiles(user_id,nickname) values ($1,'Dois  Nomes')", [B], B);
	assert.equal((await hook(" dois nomes ")).error.http_code, 409);
	console.log("PASS Nicknames: required signup metadata, hook validation, accents/case/space equivalence, atomic reservation and unique index, no partial Auth account, immutable nonblank requirement and explicit conflicts.");

	await asRole("authenticated", "insert into mytragor_decks(user_id,payload) select $1,'{\"cards\":[]}' from generate_series(1,15)", [A]);
	const full = (await asRole("authenticated", "select * from mytragor_decks")).rows;
	assert.equal(full.length, 15);
	await assert.rejects(asRole("authenticated", "insert into mytragor_decks(user_id,payload) values ($1,'{\"cards\":[]}')", [A]), /Limite de 15/);
	await asRole("authenticated", "update mytragor_decks set payload='{\"cards\":[],\"deckName\":\"Editado\"}' where id=$1", [full[0].id]);
	await asRole("authenticated", "delete from mytragor_decks where id=$1", [full[0].id]);
	await asRole("authenticated", "insert into mytragor_decks(user_id,payload,import_key) values ($1,'{\"cards\":[]}','repeat')", [A]);
	await asRole("authenticated", "insert into mytragor_decks(user_id,payload,import_key) values ($1,'{\"cards\":[]}','repeat') on conflict(user_id,import_key) do nothing", [A]);
	assert.equal((await asRole("authenticated", "select count(*)::int as n from mytragor_decks")).rows[0].n, 15);
	await asRole("authenticated", "delete from mytragor_decks where import_key='repeat'");
	await assert.rejects(asRole("authenticated", "insert into mytragor_decks(user_id,payload) values ($1,'{\"cards\":[]}'),($1,'{\"cards\":[]}')", [A]), /Limite de 15/);
	assert.equal((await asRole("authenticated", "select count(*)::int as n from mytragor_decks")).rows[0].n, 14, "Multi-deck insert rolls back completely when the quota is exceeded");
	await asRole("authenticated", "insert into mytragor_decks(user_id,payload) values ($1,'{\"cards\":[]}')", [B], B);
	await assert.rejects(asRole("authenticated", "insert into mytragor_decks(user_id,payload) values ($1,'{\"cards\":[]}')", [B]), /pertencer a conta/);
	assert.equal((await db.query("select count(*)::int as n from mytragor_decks where user_id=$1", [LEGACY])).rows[0].n, 16, "Migration never deletes legacy decks");
	await asRole("authenticated", "update mytragor_decks set payload='{\"cards\":[]}' where user_id=$1", [LEGACY], LEGACY);
	await assert.rejects(asRole("authenticated", "insert into mytragor_decks(user_id,payload) values ($1,'{\"cards\":[]}')", [LEGACY], LEGACY), /Limite de 15/);
	await assert.rejects(asRole("anon", "select * from mytragor_decks"), /permission denied/);
	await assert.rejects(asRole("authenticated", "select mytragor_deck_limit()"), /permission denied/);
	await assert.rejects(asRole("authenticated", "select mytragor_before_user_created('{}')"), /permission denied/);
	console.log("PASS Cloud quota: exactly 15, edits at quota, deletion frees a slot, repeat import at quota, whole-statement rollback, per-account isolation and preservation of legacy data.");
	console.log("LIMIT: PGlite serializes test transactions. Real cross-connection locking must also be verified on the hosted database; no remote changes in this test.");
} catch (error) {
	console.error("FAIL account limits:", error.stack);
	process.exitCode = 1;
} finally {
	await db.close();
}
