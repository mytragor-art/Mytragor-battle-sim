import { accountReady, accountStore, accountsRelease, completePasswordRecovery, hasAccountSession, recoveringPassword, releaseMessage, reportAccountError, scopedKey, supabase } from "./account/runtime";
import type { DeckDocument, InventoryItem } from "./account/store";
import { checkedNickname, MAX_CLOUD_DECKS } from "./account/store";

type AvatarOption = { id: string; label: string; img: string; kind: "chosen" | "filiacao" };
type AccessoryGroup = { key: string; title: string; description: string; options: { value: string; label: string; description: string; thumb?: string }[] };

const bridge = {
	ready: accountReady,
	get userId() { return accountStore.userId; },
	key: scopedKey,
	inventory: async () => { await accountReady; return accountStore.loadInventory(); },
	validateCosmetics: async (deck: DeckDocument, owner: string | null) => { await accountReady; return accountStore.validateDeckCosmetics(deck, owner); },
	list: async () => { await accountReady; return accountStore.list(); },
	save: async (deck: DeckDocument, owner: string | null) => { await accountReady; return accountStore.save(deck, owner); },
	remove: async (deck: DeckDocument) => { await accountReady; return accountStore.remove(deck); },
	report: reportAccountError
};
declare global {
	interface Window {
		MytragorAccount: typeof bridge;
		MytragorProfileAvatars: readonly AvatarOption[];
		MytragorAccessoryCatalog: readonly AccessoryGroup[];
	}
}
window.MytragorAccount = bridge;
window.dispatchEvent(new Event("mytragor:account-ready"));

const guestNotice = document.getElementById("guest-play-notice");
if (guestNotice) {
	guestNotice.innerHTML = `
		<div style="padding:12px 16px;border:1px solid #82704b;border-radius:8px;background:#171c29;color:#fff0cf;text-align:center;font:15px/1.5 sans-serif">
			<strong>Agora é preciso entrar na conta para jogar contra a IA ou outros jogadores.</strong><br>
			Ainda não tem conta? Cadastre-se e confirme seu e-mail. Você pode assistir às partidas sem login.<br>
			<a href="/account.html" style="display:inline-block;padding:8px 16px;margin-top:8px;border-radius:6px;background:#f5c96a;color:#211709;font-weight:bold">Entrar ou criar conta</a>
		</div>`;
	const updateGuestNotice = () => {
		guestNotice.hidden = !accountsRelease.state?.public_enabled || Boolean(accountStore.userId);
	};
	window.addEventListener("mytragor:release-change", updateGuestNotice);
	window.addEventListener("mytragor:account-change", updateGuestNotice);
	void accountReady.then(updateGuestNotice).catch(reportAccountError);
}

const root = document.getElementById("account-root");
if (!root && (location.pathname === "/" || location.pathname === "/index.html")) {
	const link = document.createElement("a");
	link.href = "/account.html";
	link.textContent = "Verificando contas…";
	link.style.cssText = "position:fixed;top:8px;right:12px;z-index:5000;background:#171c29;color:#f5c96a;padding:8px 12px;border:1px solid #82704b;border-radius:6px;font:14px sans-serif";
	document.body.appendChild(link);
	const updateLink = () => {
		if (accountStore.userId) link.textContent = "Minha conta";
		else if (!supabase) link.textContent = "Modo visitante";
		else if (!accountsRelease.state) link.textContent = "Contas indisponíveis";
		else link.textContent = accountsRelease.state.enabled ? "Conta / Entrar" : "Contas: em breve";
		link.title = releaseMessage();
	};
	window.addEventListener("mytragor:account-change", updateLink);
	window.addEventListener("mytragor:release-change", updateLink);
	void accountReady.then(updateLink).catch(reportAccountError);
} else if (root) {
	if (!Array.isArray(window.MytragorProfileAvatars) || !Array.isArray(window.MytragorAccessoryCatalog)) {
		const error = new Error("Nao foi possivel carregar o inventario. Recarregue a pagina.");
		reportAccountError(error);
		throw error;
	}
	const avatars: readonly AvatarOption[] = window.MytragorProfileAvatars;
	const accessories: readonly AccessoryGroup[] = window.MytragorAccessoryCatalog;
	const avatarButton = (option: AvatarOption | null, index: number) => `
		<button id="avatar-option-${index}" type="button" hidden class="avatar-option${option ? "" : " avatar-none"}"
			aria-pressed="false" aria-label="${option?.label || "Sem &iacute;cone"}">
			${option ? `<img src="${option.img}" alt="" width="60" height="60" loading="lazy">` : ""}
			<span>${option?.label || "Sem &iacute;cone"}</span>
		</button>`;
	const categories = [
		{ key: "icons", title: "\u00cdcones", count: avatars.length, description: "Escolha seu icone e clique em Salvar perfil para confirmar na sua conta." },
		...accessories.map(group => ({ key: group.key, title: group.title, count: group.options.length, description: `${group.description} Escolha e salve por baralho no montador.` }))
	];
	root.innerHTML = `
	<header class="account-header">
		<a class="back-link" href="/index.html">&#8592; Voltar ao simulador</a>
		<span class="brand-name">MYTRAGOR</span>
	</header>
	<section class="account-hero">
		<p class="eyebrow">Seu lugar no Sal&atilde;o Arcano</p>
		<h1>Conta Mytragor</h1>
		<p>Seu perfil e seus baralhos, prontos para acompanhar voc&ecirc; em qualquer dispositivo.</p>
	</section>
	<p id="account-status" role="status" aria-live="polite">Restaurando sessao...</p>
	<p id="release-status" role="status" aria-live="polite"></p>
	<button id="early-access" type="button" class="text-button" hidden>Acesso de teste autorizado</button>
	<button id="release-logout" type="button" class="text-button" hidden>Sair da sessao salva neste dispositivo</button>
	<div class="account-layout">
	<form id="password-form" class="panel password-panel" hidden>
		<p class="eyebrow">Recuperar acesso</p>
		<h2>Defina sua nova senha</h2>
		<p class="panel-copy">Use pelo menos 8 caracteres para proteger sua conta.</p>
		<label>Nova senha <input id="new-password" type="password" minlength="8" autocomplete="new-password" required></label>
		<label>Repita a nova senha <input id="confirm-password" type="password" minlength="8" autocomplete="new-password" required></label>
		<button class="primary">Definir nova senha</button>
	</form>
	<form id="auth-form" class="panel auth-panel" hidden>
		<h2>Entre no Sal&atilde;o Arcano</h2>
		<p class="panel-copy">Acesse sua conta ou crie uma para guardar seus baralhos.</p>
		<label>E-mail <input id="email" type="email" autocomplete="email" required maxlength="254"></label>
		<label>Senha <input id="password" type="password" autocomplete="current-password"></label>
		<label>Apelido para criar conta <input id="signup-nickname" maxlength="18" autocomplete="nickname"></label>
		<p class="hint">Obrigat&oacute;rio somente no cadastro. Exclusivo, com at&eacute; 18 caracteres; mai&uacute;sculas, acentos e espa&ccedil;os extras n&atilde;o criam outro apelido.</p>
		<div class="actions auth-actions">
			<button class="primary" name="action" value="login">Entrar</button>
			<button name="action" value="signup">Criar conta</button>
		</div>
		<div class="auth-help">
			<button class="text-button" name="action" value="reset">Recuperar senha</button>
			<button class="text-button" name="action" value="resend">Reenviar confirma&ccedil;&atilde;o</button>
		</div>
	</form>
	<section id="signed-in" class="profile-layout" hidden>
		<form id="profile-form" class="panel">
			<div class="profile-heading">
				<button id="inventory-avatar-open" type="button" class="avatar-preview" disabled
					aria-label="Escolher icone do perfil" aria-haspopup="dialog" aria-controls="inventory-dialog">
					<img id="avatar-preview" alt="" hidden>
					<span id="avatar-preview-placeholder" class="avatar-preview-placeholder" aria-hidden="true">M</span>
				</button>
				<div><h2>Seu perfil</h2><p id="avatar-caption" class="hint">Sem &iacute;cone</p>
					<p class="hint">Clique no &iacute;cone para trocar.</p></div>
			</div>
			<fieldset id="profile-fields" disabled>
				<label>Seu apelido <input id="nickname" maxlength="18" autocomplete="nickname" required></label>
				<p class="hint">Apelido exclusivo da conta, separado do nome de visitante. Mai&uacute;sculas e acentos n&atilde;o diferenciam apelidos.</p>
				<input id="avatar-value" type="hidden">
				<h3>Meu invent&aacute;rio</h3>
				<p class="hint">Abra uma categoria para ver os itens dispon&iacute;veis na sua conta.
					Os itens atuais s&atilde;o gratuitos para todos.</p>
				<div class="inventory-categories">
					${categories.map(category => `<button id="inventory-open-${category.key}" class="inventory-category" type="button"
						aria-haspopup="dialog" aria-controls="inventory-dialog">
						<span>${category.title}<small id="inventory-count-${category.key}">Carregando...</small></span><span aria-hidden="true">&#8250;</span>
					</button>`).join("")}
				</div>
				<button class="primary profile-save" type="submit">Salvar perfil</button>
			</fieldset>
		</form>
		<aside class="panel deck-panel">
			<p class="eyebrow">Sua biblioteca</p>
			<h2>Seus baralhos</h2>
			<p class="panel-copy">Os baralhos da conta ficam dispon&iacute;veis nos dispositivos em que voc&ecirc; entrar.</p>
			<p class="hint">At&eacute; ${MAX_CLOUD_DECKS} baralhos na nuvem por conta. O modo visitante continua usando seus baralhos locais.</p>
			<a class="button-link" href="/ui/decks_salvos.html">Ver meus baralhos</a>
			<hr>
			<h3>Importar deste navegador</h3>
			<p id="import-info" class="hint"></p>
			<p class="hint">A importa&ccedil;&atilde;o &eacute; opcional e envia c&oacute;pias para a conta acima.
				Os originais locais n&atilde;o s&atilde;o apagados. Repetir n&atilde;o duplica nem substitui c&oacute;pias anteriores.</p>
			<p class="hint">Se n&atilde;o couberem todos, voc&ecirc; pode usar os c&oacute;digos dos baralhos para importar individualmente as listas desejadas no montador.</p>
			<button id="import" type="button">Importar baralhos locais</button>
			<hr>
			<p class="hint">Vai usar outra conta? Saia apenas deste dispositivo.</p>
			<button id="logout" type="button">Sair da conta neste dispositivo</button>
		</aside>
	</section>
	</div>
	<dialog id="inventory-dialog" class="inventory-dialog" aria-labelledby="inventory-title" aria-describedby="inventory-description">
		<div class="inventory-dialog-header">
			<div><p class="eyebrow">Invent&aacute;rio da sua conta</p><h2 id="inventory-title"></h2></div>
			<button id="inventory-close" class="inventory-dialog-close" type="button" aria-label="Fechar inventario" autofocus>&times;</button>
		</div>
		<p id="inventory-description" class="hint"></p>
		<span class="available-badge">Dispon&iacute;veis gratuitamente nesta conta</span>
		<section id="inventory-category-icons" hidden>
			<h3>Escolhidos</h3>
			<div class="avatar-grid" role="group" aria-label="Icones de Escolhidos">
				${avatars.filter(option => option.kind === "chosen").map(option => avatarButton(option, avatars.indexOf(option) + 1)).join("")}
			</div>
			<h3>Filia&ccedil;&otilde;es</h3>
			<div class="avatar-grid" role="group" aria-label="Icones de Filiacoes">
				${avatars.filter(option => option.kind === "filiacao").map(option => avatarButton(option, avatars.indexOf(option) + 1)).join("")}
			</div>
			${avatarButton(null, 0)}
		</section>
		${accessories.map(group => `<section id="inventory-category-${group.key}" hidden>
			<div class="inventory-items">${group.options.map((option, index) => `<figure id="inventory-item-${group.key}-${index}" class="inventory-item" hidden>
				${option.thumb ? `<img src="/${option.thumb}" alt="" loading="lazy">` : ""}
				<figcaption>${option.label}<span>Dispon&iacute;vel</span></figcaption>
			</figure>`).join("")}</div>
			<div class="actions"><a class="button-link" href="/ui/decks_salvos.html">Escolher por baralho</a></div>
		</section>`).join("")}
		<div class="inventory-dialog-footer"><button id="inventory-done" type="button">Fechar</button></div>
	</dialog>
	<footer class="account-footer">
		<a href="/index.html">Continuar no simulador</a>
		<a href="/ui/decks_salvos.html">Baralhos salvos</a>
	</footer>`;

	const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
	const status = element("account-status");
	let busy = false;
	let releaseRenderPending = false;
	let earlyAccessRequested = false;
	let profileOwner: string | null = null;
	let inventoryOwner: string | null = null;
	let inventoryItems: readonly InventoryItem[] = [];
	const canUse = (category: string, id: string) => !id || inventoryItems.some(item => item.category === category && item.item_id === id);
	const inventory = element<HTMLDialogElement>("inventory-dialog");
	function closeInventory() {
		if (inventory.open) inventory.close();
		inventoryOwner = null;
	}
	function openInventory(key: string) {
		if (busy || !profileOwner || accountStore.userId !== profileOwner) {
			reportAccountError(new Error("Aguarde o perfil da conta atual carregar antes de abrir o inventario."));
			return;
		}
		const category = categories.find(item => item.key === key);
		if (!category) throw new Error("Categoria de inventario invalida.");
		inventoryOwner = profileOwner;
		element("inventory-title").textContent = category.title;
		element("inventory-description").textContent = category.description;
		for (const item of categories) element(`inventory-category-${item.key}`).hidden = item.key !== key;
		inventory.showModal();
	}
	element("inventory-avatar-open").onclick = () => openInventory("icons");
	for (const category of categories) element(`inventory-open-${category.key}`).onclick = () => openInventory(category.key);
	element("inventory-close").onclick = closeInventory;
	element("inventory-done").onclick = closeInventory;
	inventory.onkeydown = event => {
		if (event.key === "Escape") {
			event.preventDefault();
			closeInventory();
		}
	};
	inventory.onclick = event => {
		const bounds = inventory.getBoundingClientRect();
		if (event.target === inventory && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) closeInventory();
	};
	function updateAvatarPreview() {
		const value = element<HTMLInputElement>("avatar-value").value;
		const selected = avatars.find(option => option.id === value);
		const preview = element<HTMLImageElement>("avatar-preview");
		preview.hidden = !selected;
		if (selected) { preview.src = selected.img; preview.alt = selected.label; }
		element("avatar-preview-placeholder").hidden = Boolean(selected);
		element("avatar-caption").textContent = selected?.label || (value ? "\u00cdcone salvo indispon\u00edvel" : "Sem \u00edcone");
		for (let index = 0; index <= avatars.length; index++) {
			element(`avatar-option-${index}`).setAttribute("aria-pressed", String(value === (index ? avatars[index - 1].id : "")));
		}
	}
	for (let index = 0; index <= avatars.length; index++) {
		element(`avatar-option-${index}`).onclick = () => {
			if (!inventory.open || !inventoryOwner || inventoryOwner !== accountStore.userId || inventoryOwner !== profileOwner) {
				closeInventory();
				reportAccountError(new Error("A conta mudou. Reabra o inventario na conta correta."));
				return;
			}
			if (index && !canUse("icon", avatars[index - 1].id)) {
				reportAccountError(new Error("Este icone nao esta disponivel na sua conta."));
				return;
			}
			element<HTMLInputElement>("avatar-value").value = index ? avatars[index - 1].id : "";
			updateAvatarPreview();
			closeInventory();
			show("Icone selecionado. Clique em Salvar perfil para confirmar.");
		};
	}
	const show = (message: string) => { status.textContent = message; };
	function errorMessage(error: unknown): string {
		const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
		const translations: Record<string, string> = {
			"Invalid login credentials": "E-mail ou senha incorretos.",
			"Email not confirmed": "Confirme seu e-mail antes de entrar.",
			"Email rate limit exceeded": "Limite de envio de e-mails atingido. Aguarde antes de tentar novamente.",
			"email rate limit exceeded": "Limite de envio de e-mails atingido. Aguarde antes de tentar novamente.",
			"Failed to fetch": "Sem conexao. Nada foi confirmado; tente novamente.",
			"User already registered": "Este e-mail ja tem cadastro. Entre ou recupere a senha.",
			"Database error saving new user": "O banco nao confirmou o cadastro. Tente novamente; se o apelido acabou de ser reservado, escolha outro."
		};
		return translations[message] || `Nao foi possivel concluir: ${message}`;
	}
	async function perform(operation: () => Promise<void>) {
		if (busy) return;
		busy = true;
		root?.setAttribute("aria-busy", "true");
		root?.querySelectorAll<HTMLButtonElement>("button").forEach(button => { button.disabled = true; });
		show("Aguarde...");
		try { await accountReady; await operation(); }
		catch (error) { show(errorMessage(error)); console.error("Mytragor conta:", errorMessage(error)); }
		finally {
			busy = false;
			root?.removeAttribute("aria-busy");
			root?.querySelectorAll<HTMLButtonElement>("button").forEach(button => { button.disabled = false; });
			if (releaseRenderPending) {
				releaseRenderPending = false;
				void render().catch(error => show(errorMessage(error)));
			}
		}
	}
	async function render() {
		await accountReady;
		const user = accountStore.userId;
		const enabled = accountsRelease.state?.enabled === true;
		element("release-status").textContent = enabled ? releaseMessage() : "";
		element("early-access").hidden = !accountsRelease.state || enabled || earlyAccessRequested;
		element("release-logout").hidden = enabled || !hasAccountSession();
		closeInventory();
		profileOwner = null;
		inventoryItems = [];
		element<HTMLButtonElement>("inventory-avatar-open").disabled = true;
		element<HTMLFieldSetElement>("profile-fields").disabled = true;
		element("auth-form").hidden = !accountsRelease.state || Boolean(user) || (!enabled && !earlyAccessRequested);
		for (const action of ["signup", "reset", "resend"]) {
			const button = root?.querySelector<HTMLButtonElement>(`button[value="${action}"]`);
			if (button) button.hidden = !accountsRelease.state?.public_enabled;
		}
		element("signed-in").hidden = !user;
		element("password-form").hidden = !user || !recoveringPassword;
		if (!supabase) { show(releaseMessage()); return; }
		if (!user) { show(enabled ? "Entre na sua conta ou crie uma para jogar solo ou multiplayer. Consultas e partidas como espectador continuam livres." : releaseMessage()); return; }
		const { data, error } = await supabase.auth.getSession();
		if (error) throw error;
		if (accountStore.userId !== user) return;
		show(`Conta atual: ${data.session?.user.email || user}`);
		const [profile, items] = await Promise.all([accountStore.loadProfile(), accountStore.loadInventory()]);
		if (accountStore.userId !== user) return;
		inventoryItems = items;
		element("avatar-option-0").hidden = false;
		for (let index = 0; index < avatars.length; index++) element(`avatar-option-${index + 1}`).hidden = !canUse("icon", avatars[index].id);
		element("inventory-count-icons").textContent = `${avatars.filter(option => canUse("icon", option.id)).length} opcoes disponiveis`;
		for (const group of accessories) {
			group.options.forEach((option, index) => { element(`inventory-item-${group.key}-${index}`).hidden = !canUse(group.key, option.value); });
			element(`inventory-count-${group.key}`).textContent = `${group.options.filter(option => canUse(group.key, option.value)).length} opcoes disponiveis`;
		}
		element<HTMLInputElement>("nickname").value = profile?.nickname || "";
		element<HTMLInputElement>("avatar-value").value = profile?.avatar || "";
		updateAvatarPreview();
		profileOwner = user;
		element<HTMLButtonElement>("inventory-avatar-open").disabled = false;
		element<HTMLFieldSetElement>("profile-fields").disabled = false;
		element("import-info").textContent = `${accountStore.localImportCandidates().length} baralho(s) local(is) disponivel(is).`;
	}
	const callbackError = new URLSearchParams(location.hash.slice(1)).get("error_description")
		|| new URLSearchParams(location.search).get("error_description");
	void render().then(() => { if (callbackError) show(`Link de e-mail invalido ou expirado: ${callbackError}`); }).catch(error => show(errorMessage(error)));
	window.addEventListener("mytragor:account-change", () => {
		closeInventory();
		if (!busy) void render().catch(error => show(errorMessage(error)));
	});
	window.addEventListener("mytragor:release-change", () => {
		closeInventory();
		if (busy) releaseRenderPending = true;
		else void render().catch(error => show(errorMessage(error)));
	});
	element("early-access").onclick = () => {
		earlyAccessRequested = true;
		void render().catch(error => show(errorMessage(error)));
	};

	const callbackUrl = () => {
		const redirect = new URL(import.meta.env.VITE_AUTH_REDIRECT_URL || "/account.html", location.origin);
		if (redirect.origin !== location.origin || redirect.pathname !== "/account.html") throw new Error("O retorno de autenticacao deve ser /account.html nesta origem.");
		return redirect.href;
	};
	element<HTMLFormElement>("auth-form").onsubmit = event => {
		event.preventDefault();
		const action = (event.submitter as HTMLButtonElement | null)?.value || "login";
		void perform(async () => {
			if (!supabase) throw new Error("Configure o Supabase antes de usar contas.");
			if (action !== "login") {
				await accountsRelease.require();
				if (!accountsRelease.state?.public_enabled) throw new Error("O cadastro publico ainda nao foi liberado.");
			}
			const email = element<HTMLInputElement>("email").value.trim();
			const password = element<HTMLInputElement>("password").value;
			if ((action === "login" || action === "signup") && !password) throw new Error("Informe a senha.");
			if (action === "signup" && password.length < 8) throw new Error("Use uma senha com pelo menos 8 caracteres.");
			if (action === "login") {
				const { error } = await supabase.auth.signInWithPassword({ email, password });
				if (error) throw error;
				await accountsRelease.require();
				show("Login confirmado. Abrindo o simulador...");
				location.assign("/index.html");
			} else if (action === "signup") {
				const nickname = checkedNickname(element<HTMLInputElement>("signup-nickname").value);
				const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callbackUrl(), data: { nickname } } });
				if (error) throw error;
				show("Solicitacao recebida. Verifique seu e-mail e confirme o cadastro antes de entrar.");
			} else if (action === "reset") {
				const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: callbackUrl() });
				if (error) throw error;
				show("Se houver uma conta para este e-mail, voce recebera um link para definir nova senha.");
			} else {
				const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: callbackUrl() } });
				if (error) throw error;
				show("Confirmacao solicitada. Verifique seu e-mail.");
			}
			element<HTMLInputElement>("password").value = "";
		});
	};
	element<HTMLFormElement>("profile-form").onsubmit = event => {
		event.preventDefault();
		const owner = profileOwner;
		void perform(async () => {
			if (!owner) throw new Error("Aguarde o carregamento do perfil antes de salvar.");
			accountStore.assertUser(owner);
			await accountStore.saveProfile(element<HTMLInputElement>("nickname").value, element<HTMLInputElement>("avatar-value").value);
			show("Perfil salvo. Apelido e \u00edcone confirmados na conta.");
		});
	};
	const signOut = () => void perform(async () => {
		if (!supabase) throw new Error("Supabase nao configurado.");
		const { error } = await supabase.auth.signOut({ scope: "local" });
		if (error) throw error;
		accountStore.setUser(null);
		await render();
	});
	element("logout").onclick = signOut;
	element("release-logout").onclick = signOut;
	element("import").onclick = () => void perform(async () => {
		const { data, error } = await supabase!.auth.getSession();
		if (error) throw error;
		if (!confirm(`Importar copias dos baralhos locais para ${data.session?.user.email}?`)) { await render(); return; }
		const count = await accountStore.importLocal();
		show(`${count} baralho(s) com gravacao remota confirmada. Originais preservados.`);
	});
	element<HTMLFormElement>("password-form").onsubmit = event => {
		event.preventDefault();
		void perform(async () => {
			await accountsRelease.require();
			const password = element<HTMLInputElement>("new-password").value;
			if (password !== element<HTMLInputElement>("confirm-password").value) throw new Error("As senhas nao conferem.");
			if (password.length < 8) throw new Error("Use pelo menos 8 caracteres.");
			const { error } = await supabase!.auth.updateUser({ password });
			if (error) throw error;
			completePasswordRecovery();
			element<HTMLFormElement>("password-form").reset();
			element("password-form").hidden = true;
			show("Nova senha definida. Sua sessao permanece ativa.");
		});
	};
}
