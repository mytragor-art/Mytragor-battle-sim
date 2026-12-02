export function supabaseConfig(): { url: string; key: string } {
	const url = process.env.SUPABASE_URL?.trim();
	const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
	if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key || !key.startsWith("sb_publishable_")) {
		throw new Error("Configure URL e chave publicavel do Supabase no servidor.");
	}
	return { url, key };
}

export async function requireAccountsRelease(accessToken: string): Promise<void> {
	const { url, key } = supabaseConfig();
	const response = await fetch(`${url}/rest/v1/rpc/mytragor_feature_status`, {
		method: "POST",
		headers: { apikey: key, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
		body: JSON.stringify({ p_feature_id: "accounts_and_decks" }),
		signal: AbortSignal.timeout(10000)
	});
	if (!response.ok) throw new Error("Nao foi possivel autorizar o acesso a contas. O modo visitante continua disponivel.");
	const rows: unknown = await response.json();
	if (!Array.isArray(rows) || rows.length !== 1 || !rows[0]
		|| rows[0].feature_id !== "accounts_and_decks" || rows[0].enabled !== true) {
		throw new Error("Contas e baralhos na nuvem ainda nao estao liberados.");
	}
}
