import { buildCurve } from "./animationHelpers";

type Slot = "p1" | "p2";
type Attack = {
	attackId: string;
	attackerSlot: Slot;
	attackerPos: number;
	attackerName: string;
	targetSlot: Slot;
	target: "leader" | "ally";
	targetPos: number;
	targetName: string;
	originalTargetName: string;
	redirected: boolean;
};
type Result = { cancelled: boolean; text: string; damage?: number };
type Entry = {
	attack: Attack;
	redirect: Attack | null;
	result: Result | null;
	shownAt: number;
	holdState: boolean;
};

export type CombatPresentation = ReturnType<typeof createCombatPresentation>;

const DECLARATION_MS = 750;
const RESULT_MS = 650;

function parseAttack(value: unknown): Attack | null {
	if (!value || typeof value !== "object") return null;
	const data = value as Record<string, unknown>;
	const attackerSlot = data.attackerSlot;
	const targetSlot = data.targetSlot || (attackerSlot === "p1" ? "p2" : "p1");
	const attackerPos = Number(data.attackerPos);
	const targetPos = data.target === "leader" ? -1 : Number(data.targetPos);
	if ((attackerSlot !== "p1" && attackerSlot !== "p2") || (targetSlot !== "p1" && targetSlot !== "p2")
		|| !Number.isInteger(attackerPos) || attackerPos < -1 || attackerPos > 4
		|| (data.target !== "leader" && data.target !== "ally")
		|| !Number.isInteger(targetPos) || targetPos < -1 || targetPos > 4
		|| (data.target === "ally" && targetPos < 0)) return null;
	return {
		attackId: String(data.attackId || `${attackerSlot}:${attackerPos}:${data.seq || 0}`),
		attackerSlot, attackerPos, attackerName: String(data.attackerName || data.attackerId || "Atacante"),
		targetSlot, target: data.target, targetPos,
		targetName: String(data.targetName || data.targetCardId || "Alvo"),
		originalTargetName: String(data.originalTargetName || data.targetName || "Alvo"),
		redirected: data.redirected === true
	};
}

export function createCombatPresentation(resolveElement: (slot: Slot, pos: number) => HTMLElement | null) {
	const notice = document.createElement("div");
	notice.className = "combatNotice";
	notice.id = "combatNotice";
	notice.setAttribute("role", "status");
	notice.setAttribute("aria-live", "polite");
	notice.hidden = true;
	const badge = document.createElement("strong");
	const text = document.createElement("span");
	notice.append(badge, text);

	const ns = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(ns, "svg");
	svg.id = "combatAttackSvg";
	svg.classList.add("combatAttackSvg");
	svg.setAttribute("aria-hidden", "true");
	const defs = document.createElementNS(ns, "defs");
	const marker = document.createElementNS(ns, "marker");
	marker.id = "combatArrowHead";
	marker.setAttribute("viewBox", "0 0 12 12");
	marker.setAttribute("markerWidth", "5");
	marker.setAttribute("markerHeight", "5");
	marker.setAttribute("refX", "10");
	marker.setAttribute("refY", "6");
	marker.setAttribute("orient", "auto");
	const head = document.createElementNS(ns, "path");
	head.setAttribute("d", "M 1 1 L 11 6 L 1 11 Z");
	head.setAttribute("fill", "#efc28c");
	marker.append(head);
	defs.append(marker);
	const halo = document.createElementNS(ns, "path");
	halo.classList.add("combatAttackHalo");
	const path = document.createElementNS(ns, "path");
	path.classList.add("combatAttackPath");
	svg.append(defs, halo, path);
	svg.style.display = "none";
	document.body.append(svg, notice);

	const queue: Entry[] = [];
	const completed = new Set<string>();
	let current: Entry | null = null;
	let timer = 0;
	let frame = 0;
	let delayedState: (() => void) | null = null;
	let finishMatch: (() => void) | null = null;
	let from: HTMLElement | null = null;
	let to: HTMLElement | null = null;
	let showingResult = false;

	function clearHighlights() {
		from?.classList.remove("combatDeclaredAttacker");
		to?.classList.remove("combatDeclaredTarget");
		from = null;
		to = null;
	}

	function draw() {
		if (!current) return;
		const attack = current.attack;
		const nextFrom = resolveElement(attack.attackerSlot, attack.attackerPos);
		const nextTo = resolveElement(attack.targetSlot, attack.targetPos);
		if (nextFrom !== from || nextTo !== to) {
			clearHighlights();
			from = nextFrom;
			to = nextTo;
			from?.classList.add("combatDeclaredAttacker");
			to?.classList.add("combatDeclaredTarget");
		}
		if (from && to) {
			const a = from.getBoundingClientRect();
			const b = to.getBoundingClientRect();
			const d = buildCurve(a.left + a.width / 2, a.top + a.height / 2, b.left + b.width / 2, b.top + b.height / 2);
			halo.setAttribute("d", d);
			path.setAttribute("d", d);
			svg.style.display = "block";
		} else {
			svg.style.display = "none";
		}
		frame = window.requestAnimationFrame(draw);
	}

	function spawnDamagePop(target: HTMLElement | null, damage: number) {
		if (!target || damage <= 0) return;
		target.classList.remove("anim-damage");
		void target.offsetWidth;
		target.classList.add("anim-damage");
		const rect = target.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const pop = document.createElement("div");
		pop.className = "combatDamagePop";
		pop.setAttribute("aria-hidden", "true");
		pop.textContent = `-${damage}`;
		pop.style.left = `${rect.left + rect.width / 2}px`;
		pop.style.top = `${rect.top + rect.height / 2}px`;
		document.body.appendChild(pop);
		let cleanupTimer = 0;
		const cleanup = () => {
			window.clearTimeout(cleanupTimer);
			target.classList.remove("anim-damage");
			pop.remove();
		};
		pop.addEventListener("animationend", cleanup, { once: true });
		cleanupTimer = window.setTimeout(cleanup, RESULT_MS);
	}

	function flushState() {
		const apply = delayedState;
		delayedState = null;
		apply?.();
	}

	function showDeclaration() {
		if (!current) return;
		const attack = current.attack;
		notice.hidden = false;
		notice.dataset.stage = attack.redirected ? "redirected" : "declared";
		badge.textContent = attack.redirected ? "Interpor" : "Ataque";
		text.textContent = attack.redirected
			? `${attack.targetName} interpõe: recebe o ataque de ${attack.attackerName} no lugar de ${attack.originalTargetName}.`
			: `${attack.attackerName} ataca ${attack.targetName}.`;
	}

	function startNext() {
		current = queue.shift() || null;
		showingResult = false;
		if (!current) {
			notice.hidden = true;
			svg.style.display = "none";
			window.cancelAnimationFrame(frame);
			clearHighlights();
			flushState();
			const done = finishMatch;
			finishMatch = null;
			done?.();
			return;
		}
		current.shownAt = performance.now();
		showDeclaration();
		window.cancelAnimationFrame(frame);
		draw();
		advance();
	}

	function advance() {
		window.clearTimeout(timer);
		if (!current || showingResult) return;
		if (!current.redirect && !current.result) return;
		const remaining = Math.max(0, DECLARATION_MS - (performance.now() - current.shownAt));
		timer = window.setTimeout(() => {
			if (!current) return;
			if (current.redirect) {
				current.attack = current.redirect;
				current.redirect = null;
				current.shownAt = performance.now();
				current.holdState = true;
				showDeclaration();
				window.cancelAnimationFrame(frame);
				draw();
				advance();
				return;
			}
			if (!current.result) return;
			showingResult = true;
			current.holdState = false;
			notice.dataset.stage = current.result.cancelled ? "cancelled" : "resolved";
			badge.textContent = current.result.cancelled ? "Ataque negado" : "Resultado";
			text.textContent = `${current.attack.attackerName} → ${current.attack.targetName}: ${current.result.text}`;
			if (!current.result.cancelled && (current.result.damage || 0) > 0) {
				spawnDamagePop(to, current.result.damage || 0);
			}
			flushState();
			timer = window.setTimeout(() => {
				if (current) completed.add(current.attack.attackId);
				if (completed.size > 100) {
					const oldest = completed.values().next().value;
					if (oldest) completed.delete(oldest);
				}
				clearHighlights();
				startNext();
			}, RESULT_MS);
		}, remaining);
	}

	function event(name: string, payload: unknown) {
		const attack = parseAttack(payload);
		if (!attack) {
			console.error("[COMBAT] Invalid public attack event", name, payload);
			return;
		}
		if (completed.has(attack.attackId)) return;
		let entry = current?.attack.attackId === attack.attackId ? current : queue.find(item => item.attack.attackId === attack.attackId);
		if (!entry) {
			entry = { attack, redirect: null, result: null, shownAt: 0, holdState: true };
			queue.push(entry);
		}
		if (name === "attack_redirected") {
			entry.redirect = attack;
			entry.holdState = true;
		}
		if (name === "attack_resolved" || name === "attack_cancelled") {
			entry.holdState = true;
			const data = payload as Record<string, unknown>;
			const damage = name === "attack_resolved" && data.hit !== false ? Math.max(0, Number(data.damage || 0)) : 0;
			entry.result = {
				cancelled: name === "attack_cancelled",
				damage,
				text: name === "attack_cancelled" ? String(data.reason || "Ataque cancelado.")
					: data.hit === false ? "Não causou dano." : `${damage} de dano.`
			};
		}
		if (!current) startNext();
		else if (current === entry) advance();
	}

	function reaction() {
		if (current) current.holdState = false;
		flushState();
	}

	return {
		event,
		sync(apply: () => void, pendingAttack?: unknown) {
			if (pendingAttack && typeof pendingAttack === "object"
				&& "active" in pendingAttack && pendingAttack.active === true) {
				if (!current) {
					apply();
					event("attack_declared", pendingAttack);
					reaction();
					return;
				}
				if (!current.result) reaction();
			}
			if (current?.holdState) delayedState = apply;
			else apply();
		},
		reaction,
		finish(done: () => void) {
			if (!current) { done(); return; }
			finishMatch = done;
			if (!current.result) current.result = { cancelled: true, text: "Partida encerrada." };
			advance();
		},
		reset() {
			window.clearTimeout(timer);
			window.cancelAnimationFrame(frame);
			queue.length = 0;
			completed.clear();
			current = null;
			delayedState = null;
			finishMatch = null;
			clearHighlights();
			notice.hidden = true;
			svg.style.display = "none";
		}
	};
}
