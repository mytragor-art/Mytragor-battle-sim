export function supabaseConfig(): { url: string; key: string } {
	const url = process.env.SUPABASE_URL?.trim();
	const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
	if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key || !key.startsWith("sb_publishable_")) {
		throw new Error("Configure URL e chave publicavel do Supabase no servidor.");
	}
	return { url, key };
}

export async function requireAccountsRelease(accessToken: string | null): Promise<void> {
	// Local rooms without an account backend are guest-only.
	if (!accessToken && !process.env.SUPABASE_URL && !process.env.SUPABASE_PUBLISHABLE_KEY
		&& !process.env.RAILWAY_ENVIRONMENT && process.env.NODE_ENV !== "production") return;
	const { url, key } = supabaseConfig();
	const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
	if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
	const response = await fetch(`${url}/rest/v1/rpc/mytragor_feature_status`, {
		method: "POST",
		headers,
		body: JSON.stringify({ p_feature_id: "accounts_and_decks" }),
		signal: AbortSignal.timeout(10000)
	});
	if (!response.ok) throw new Error("Nao foi possivel confirmar o acesso ao jogo. Tente novamente.");
	const rows: unknown = await response.json();
	if (!Array.isArray(rows) || rows.length !== 1 || !rows[0]
		|| rows[0].feature_id !== "accounts_and_decks" || typeof rows[0].public_enabled !== "boolean"
		|| typeof rows[0].enabled !== "boolean" || (rows[0].public_enabled && !rows[0].enabled)) {
		throw new Error("Programacao de contas invalida.");
	}
	if (!accessToken && rows[0].public_enabled) throw new Error("Entre na sua conta ou crie uma para jogar.");
	if (accessToken && !rows[0].enabled) throw new Error("Contas e baralhos na nuvem ainda nao estao liberados.");
}
