import { createClient } from "@supabase/supabase-js";
import { AccountStore } from "./store";
import { ReleaseGate } from "./releases";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
let configError = "";
const inventoryFlag = import.meta.env.VITE_INVENTORY_ENABLED?.trim() || "false";
if (inventoryFlag !== "true" && inventoryFlag !== "false") configError = "VITE_INVENTORY_ENABLED deve ser true ou false.";
export const inventoryEnabled = inventoryFlag === "true";
if (Boolean(url) !== Boolean(key)) configError = "Configure URL e chave publicavel do Supabase juntas.";
if (key && !key.startsWith("sb_publishable_")) {
	try {
		const payload = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
		if (payload.role !== "anon") configError = "Use somente a chave publica anon ou publishable no cliente.";
	} catch { configError = "Chave publica do Supabase invalida."; }
}
if (url && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) configError = "URL Supabase invalida. Confirme o projeto de Sao Paulo.";

export function reportAccountError(error: unknown, showNotice = true): void {
	const message = error instanceof Error ? error.message
		: error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
	console.error("Mytragor conta:", message);
	window.dispatchEvent(new CustomEvent("mytragor:account-error", { detail: message }));
	if (!showNotice) return;
	let notice = document.getElementById("account-error");
	if (!notice) {
		notice = document.createElement("div");
		notice.id = "account-error";
		notice.setAttribute("role", "alert");
		notice.style.cssText = "position:fixed;bottom:60px;left:12px;right:12px;z-index:10000;background:#431d20;color:white;padding:12px;border:1px solid #e89b88";
		document.body.appendChild(notice);
	}
	notice.textContent = message;
}

export const supabase = !configError && url && key ? createClient(url, key, {
	auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
}) : null;

export const accountStore = new AccountStore(supabase, localStorage,
	() => window.dispatchEvent(new Event("mytragor:account-change")), reportAccountError, inventoryEnabled,
	() => accountsRelease.require());
let authUserId: string | null = null;
export function hasAccountSession(): boolean { return authUserId !== null; }
export const accountsRelease = new ReleaseGate(async () => {
	if (!supabase) throw new Error("Supabase nao configurado.");
	const { data, error } = await supabase.rpc("mytragor_feature_status", { p_feature_id: "accounts_and_decks" })
		.abortSignal(AbortSignal.timeout(10000));
	if (error) throw error;
	return data;
}, () => {
	accountStore.setUser(accountsRelease.state?.enabled ? authUserId : null);
	window.dispatchEvent(new Event("mytragor:release-change"));
});

export function releaseMessage(): string {
	if (configError) return configError;
	if (!supabase) return "Modo visitante: as contas estão desativadas neste ambiente. Seus baralhos ficam neste navegador.";
	const state = accountsRelease.state;
	if (!state) return "Não foi possível consultar as contas. Verifique sua conexão e tente novamente.";
	if (state.enabled) return state.public_enabled ? "Contas e baralhos na nuvem liberados." : "Acesso antecipado autorizado para esta conta.";
	const date = new Intl.DateTimeFormat("pt-BR", {
		timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short"
	}).format(new Date(state.starts_at));
	return `Contas e baralhos na nuvem indisponiveis no momento. Lancamento previsto: ${date} (Brasilia). Continue como visitante.`;
}

function updateSessionOwner(id: string | null): void {
	if (authUserId !== id) {
		authUserId = id;
		accountsRelease.invalidate();
	}
}

async function synchronizeSession(id: string | null): Promise<void> {
	if (id !== authUserId) return;
	try { await accountsRelease.refresh(); }
	catch (error) { reportAccountError(error, false); return; }
	if (id && accountStore.userId === id) await accountStore.loadProfile();
}

export let recoveringPassword = new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";
export function completePasswordRecovery(): void { recoveringPassword = false; }

export const accountReady = (async () => {
	accountStore.setUser(null);
	if (configError) { reportAccountError(new Error(configError)); return; }
	if (!supabase) return;
	const { data, error } = await supabase.auth.getSession();
	if (error) reportAccountError(error);
	updateSessionOwner(data.session?.user.id || null);
	try { await synchronizeSession(authUserId); }
	catch (failure) { reportAccountError(failure); }
})();
void accountReady.catch(reportAccountError);

supabase?.auth.onAuthStateChange((event, session) => {
	if (event === "PASSWORD_RECOVERY") recoveringPassword = true;
	if (event === "SIGNED_OUT") recoveringPassword = false;
	if (event === "INITIAL_SESSION") return;
	// Invalidate the previous account before the login handler starts its release check.
	const id = session?.user.id || null;
	updateSessionOwner(id);
	setTimeout(() => { void synchronizeSession(id).catch(reportAccountError); }, 0);
});

function refreshRelease(): void {
	if (supabase) void accountsRelease.refresh().catch(error => reportAccountError(error, false));
}
if (supabase) window.setInterval(refreshRelease, 30000);
window.addEventListener("focus", refreshRelease);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshRelease(); });

export function scopedKey(key: string): string { return accountStore.key(key); }

export async function accountAccessToken(): Promise<string | null> {
	await accountReady;
	if (configError) throw new Error(configError);
	if (!supabase) return null;
	await accountsRelease.refresh();
	if (!accountStore.userId) {
		if (!accountsRelease.state?.public_enabled) return null;
		location.assign("/account.html");
		throw new Error("Entre na sua conta ou crie uma para jogar.");
	}
	const owner = accountStore.userId;
	const { data, error } = await supabase.auth.getSession();
	if (error) throw error;
	if ((data.session?.user.id || null) !== owner || accountStore.userId !== owner) throw new Error("A conta mudou. Reentre na sala.");
	return data.session?.access_token || null;
}

window.addEventListener("storage", event => {
	if (event.key?.startsWith("mytragor.account.") || event.key === "mytragor_decks") {
		window.dispatchEvent(new Event("mytragor:account-change"));
	}
});
