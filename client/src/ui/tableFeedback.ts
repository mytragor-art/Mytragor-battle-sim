export type CardFlashOptions = {
	cardId: string;
	name: string;
	imageSrc: string;
	label: string;
	tone?: "gold" | "spell" | "trick" | "env" | "power" | "enemy";
	deferState?: boolean;
};

export const CARD_FLASH_MS = 820;

const SFX_STORAGE_KEY = "mytragor_sfx_muted";
let audioCtx: AudioContext | null = null;
let sfxMuted = false;
let sfxInitialized = false;
let flashEl: HTMLElement | null = null;
let flashBlocksState = false;
let flashTimer = 0;
let pendingAfterFlash: (() => void) | null = null;
let turnBannerEl: HTMLElement | null = null;
let turnBannerTimer = 0;

function readMutedPref(): boolean {
	try {
		return window.localStorage.getItem(SFX_STORAGE_KEY) === "1";
	} catch {
		return false;
	}
}

function writeMutedPref(muted: boolean): void {
	try {
		window.localStorage.setItem(SFX_STORAGE_KEY, muted ? "1" : "0");
	} catch {
		/* ignore storage errors */
	}
}

function unlockAudioContext(): AudioContext | null {
	const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtor) return null;
	if (!audioCtx) {
		try {
			audioCtx = new AudioCtor();
		} catch {
			return null;
		}
	}
	if (audioCtx.state === "suspended") {
		audioCtx.resume().catch(() => {});
	}
	return audioCtx;
}

function getAudioContext(): AudioContext | null {
	if (sfxMuted) return null;
	return unlockAudioContext();
}

function tone(ctx: AudioContext, freq: number, startOffset: number, duration: number, type: OscillatorType, gainPeak: number, endFreq?: number): void {
	const now = ctx.currentTime + startOffset;
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(freq, now);
	if (endFreq && endFreq > 0) {
		osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
	}
	gain.gain.setValueAtTime(0.0001, now);
	gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.015, duration * 0.2));
	gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
	osc.connect(gain);
	gain.connect(ctx.destination);
	osc.start(now);
	osc.stop(now + duration + 0.03);
}

export function playTurnSfx(): void {
	const ctx = getAudioContext();
	if (!ctx) return;
	tone(ctx, 440, 0, 0.2, "sine", 0.14);
	tone(ctx, 587.33, 0.09, 0.28, "sine", 0.12);
}

export function initTableFeedback(): void {
	if (sfxInitialized) return;
	sfxInitialized = true;
	sfxMuted = readMutedPref();

	const unlockOnce = () => {
		if (!sfxMuted) unlockAudioContext();
	};
	window.addEventListener("pointerdown", unlockOnce, { passive: true });
	window.addEventListener("keydown", unlockOnce, { passive: true });

	if (document.getElementById("sfxToggleBtn")) return;
	const button = document.createElement("button");
	button.id = "sfxToggleBtn";
	button.type = "button";
	button.className = "sfxToggleBtn";
	const syncButton = () => {
		button.textContent = sfxMuted ? "🔇" : "🔊";
		button.title = sfxMuted ? "Ativar sons da partida" : "Silenciar sons da partida";
		button.setAttribute("aria-label", button.title);
		button.setAttribute("aria-pressed", sfxMuted ? "true" : "false");
	};
	syncButton();
	button.onclick = () => {
		sfxMuted = !sfxMuted;
		writeMutedPref(sfxMuted);
		syncButton();
		if (!sfxMuted) playTurnSfx();
	};
	document.body.appendChild(button);
}

function flushPendingAfterFlash(): void {
	const apply = pendingAfterFlash;
	pendingAfterFlash = null;
	apply?.();
}

export function isCardFlashActive(): boolean {
	return flashEl !== null && flashBlocksState;
}

export function runAfterCardFlash(apply: () => void): void {
	if (!flashEl || !flashBlocksState) {
		apply();
		return;
	}
	pendingAfterFlash = apply;
}

export function showCardActivationFlash(options: CardFlashOptions): void {
	if (!options.imageSrc) return;
	window.clearTimeout(flashTimer);
	flashEl?.remove();
	flashEl = null;
	flashBlocksState = options.deferState !== false;

	const container = document.createElement("div");
	container.className = "cardActivationFlash";
	container.dataset.tone = options.tone || "gold";
	container.setAttribute("aria-hidden", "true");

	const badge = document.createElement("span");
	badge.className = "cardActivationFlashLabel";
	badge.textContent = options.label;

	const frame = document.createElement("div");
	frame.className = "cardActivationFlashFrame";
	const img = document.createElement("img");
	img.src = options.imageSrc;
	img.alt = options.name || options.cardId;
	img.decoding = "async";
	frame.appendChild(img);

	const title = document.createElement("strong");
	title.className = "cardActivationFlashName";
	title.textContent = options.name || options.cardId;

	container.append(badge, frame, title);
	document.body.appendChild(container);
	flashEl = container;

	const cleanup = () => {
		window.clearTimeout(flashTimer);
		if (flashEl === container) {
			flashEl = null;
			flashBlocksState = false;
		}
		container.remove();
		flushPendingAfterFlash();
	};
	container.addEventListener("animationend", cleanup, { once: true });
	flashTimer = window.setTimeout(cleanup, CARD_FLASH_MS + 40);
}

let deferredTurnBanner: { isMyTurn: boolean; customText?: string } | null = null;
let mulliganShowcaseActive = false;

export function isMulliganShowcaseRunning(): boolean {
	return mulliganShowcaseActive;
}

export function showTurnBanner(isMyTurn: boolean, customText?: string): void {
	if (mulliganShowcaseActive) {
		deferredTurnBanner = { isMyTurn, customText };
		return;
	}
	window.clearTimeout(turnBannerTimer);
	turnBannerEl?.remove();

	const banner = document.createElement("div");
	banner.className = "turnBanner";
	banner.dataset.owner = isMyTurn ? "you" : "enemy";
	banner.setAttribute("aria-hidden", "true");
	banner.textContent = customText || (isMyTurn ? "Seu turno" : "Turno do oponente");
	document.body.appendChild(banner);
	turnBannerEl = banner;

	const cleanup = () => {
		window.clearTimeout(turnBannerTimer);
		if (turnBannerEl === banner) turnBannerEl = null;
		banner.remove();
	};
	banner.addEventListener("animationend", cleanup, { once: true });
	turnBannerTimer = window.setTimeout(cleanup, 1150);
}

export type MulliganCardOrigin = {
	rect: DOMRect;
	cardId: string;
	imageSrc: string;
	swapped: boolean;
};

const activeDeckGhosts = new Set<HTMLElement>();
const activeDeckTimers = new Set<number>();

function trackTimer(id: number): number {
	activeDeckTimers.add(id);
	return id;
}

const FALLBACK_CARD_BACK_SRC = "/publicadas/ui/layout-background.ai.thumb.webp";

function createFaceElement(imageSrc: string, fallbackSrc: string, isBack: boolean): HTMLDivElement {
	const face = document.createElement("div");
	face.style.position = "absolute";
	face.style.inset = "0";
	face.style.borderRadius = "inherit";
	face.style.overflow = "hidden";
	face.style.backfaceVisibility = "hidden";
	(face.style as CSSStyleDeclaration & { webkitBackfaceVisibility?: string }).webkitBackfaceVisibility = "hidden";
	face.style.background = "#121622";
	face.style.boxShadow = "0 16px 32px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(242, 212, 144, 0.48)";
	if (isBack) {
		face.style.transform = "rotateY(180deg)";
	}

	const img = document.createElement("img");
	img.className = "slotCardImg";
	img.alt = "";
	img.decoding = "sync";
	img.style.display = "block";
	img.style.width = "100%";
	img.style.height = "100%";
	img.style.objectFit = "cover";
	const primary = imageSrc || fallbackSrc || FALLBACK_CARD_BACK_SRC;
	img.onerror = () => {
		if (fallbackSrc && img.src !== fallbackSrc && !img.src.endsWith(fallbackSrc)) {
			img.src = fallbackSrc;
			return;
		}
		img.onerror = null;
		img.src = FALLBACK_CARD_BACK_SRC;
	};
	img.src = primary;
	face.appendChild(img);
	return face;
}

function spawnTwoSidedGhost(
	rect: DOMRect,
	frontSrc: string,
	backSrc: string,
	zIndex = 10020
): HTMLDivElement {
	const ghost = document.createElement("div");
	ghost.className = "deckActionGhost";
	ghost.setAttribute("aria-hidden", "true");
	ghost.style.position = "fixed";
	ghost.style.left = `${rect.left}px`;
	ghost.style.top = `${rect.top}px`;
	ghost.style.width = `${rect.width}px`;
	ghost.style.height = `${rect.height}px`;
	ghost.style.margin = "0";
	ghost.style.borderRadius = `${Math.max(7, Math.round(rect.width * 0.08))}px`;
	ghost.style.overflow = "visible";
	ghost.style.pointerEvents = "none";
	ghost.style.zIndex = String(zIndex);
	ghost.style.transformOrigin = "center center";
	ghost.style.transformStyle = "preserve-3d";
	ghost.style.willChange = "transform, opacity, filter";

	const safeBack = backSrc || FALLBACK_CARD_BACK_SRC;
	const safeFront = frontSrc || safeBack;
	ghost.appendChild(createFaceElement(safeFront, safeBack, false));
	ghost.appendChild(createFaceElement(safeBack, FALLBACK_CARD_BACK_SRC, true));

	document.body.appendChild(ghost);
	activeDeckGhosts.add(ghost);
	return ghost;
}

function removeGhost(el: HTMLElement): void {
	activeDeckGhosts.delete(el);
	el.remove();
}

function spawnDeckMicroBadge(deckEl: HTMLElement | null, label: string, durationMs = 820): void {
	const rect = deckEl?.getBoundingClientRect();
	if (!rect || rect.width <= 0) return;
	const badge = document.createElement("div");
	badge.className = "deckActionMicroBadge";
	badge.setAttribute("aria-hidden", "true");
	badge.textContent = label;
	badge.style.left = `${rect.left + rect.width / 2}px`;
	badge.style.top = `${Math.max(18, rect.top - 10)}px`;
	document.body.appendChild(badge);
	activeDeckGhosts.add(badge);
	trackTimer(window.setTimeout(() => removeGhost(badge), durationMs));
}

function pulseDeckLiftTuck(deckEl: HTMLElement | null, delayMs = 0): void {
	if (!deckEl) return;
	trackTimer(window.setTimeout(() => {
		deckEl.classList.remove("anim-deck-tuck");
		void deckEl.offsetWidth;
		deckEl.classList.add("anim-deck-tuck");
		trackTimer(window.setTimeout(() => deckEl.classList.remove("anim-deck-tuck"), 480));
	}, delayMs));
}

/**
 * Visible 5-card riffle & cut shuffle animation over a deck pile (~840ms).
 */
export function playDeckShuffleAnimation(deckEl: HTMLElement | null, sleeveSrc: string): void {
	if (!deckEl || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
	const rect = deckEl.getBoundingClientRect();
	if (rect.width <= 0 || rect.height <= 0) return;

	spawnDeckMicroBadge(deckEl, "Embaralhando", 860);

	const count = 5;
	const cards: HTMLDivElement[] = [];
	for (let i = 0; i < count; i += 1) {
		const ghost = spawnTwoSidedGhost(rect, sleeveSrc, sleeveSrc, 10022 + i);
		cards.push(ghost);
	}

	// Pass 1 (0..220ms): Cut & fan halves left and right
	window.requestAnimationFrame(() => {
		cards.forEach((card, i) => {
			const dir = i % 2 === 0 ? -1 : 1;
			const spread = 26 + (i % 3) * 5;
			card.style.transition = "transform 210ms cubic-bezier(.22, 1, .36, 1)";
			card.style.transform = `translate(${dir * spread}px, ${-6 - i * 1.5}px) rotate(${dir * (11 + i)}deg)`;
		});
	});

	// Pass 2 (230..480ms): Riffle interleave cascade into center
	cards.forEach((card, i) => {
		trackTimer(window.setTimeout(() => {
			const dir = i % 2 === 0 ? 1 : -1;
			card.style.transition = "transform 210ms cubic-bezier(.22, 1, .36, 1)";
			card.style.transform = `translate(${dir * 8}px, -10px) rotate(${dir * 4}deg)`;
		}, 220 + i * 34));
	});

	// Pass 3 (490..660ms): Quick overhand cut
	cards.forEach((card, i) => {
		trackTimer(window.setTimeout(() => {
			const lift = i >= 3 ? -20 : 2;
			const shift = i >= 3 ? -16 : 4;
			card.style.transition = "transform 160ms ease-out";
			card.style.transform = `translate(${shift}px, ${lift}px) rotate(${i >= 3 ? -6 : 2}deg)`;
		}, 480));
	});

	// Pass 4 (650..830ms): Square cleanly onto the deck stack
	trackTimer(window.setTimeout(() => {
		cards.forEach((card) => {
			card.style.transition = "transform 170ms cubic-bezier(.22, 1, .36, 1), opacity 140ms ease 40ms";
			card.style.transform = "translate(0px, 0px) rotate(0deg)";
			card.style.opacity = "0";
		});
	}, 650));

	trackTimer(window.setTimeout(() => {
		for (const card of cards) removeGhost(card);
	}, 850));
}

/**
 * Animates putting 1+ cards on the BOTTOM of a deck (either from hand or from the top of the deck, ~780ms).
 */
export function playPutCardBottomDeckAnimation(options: {
	deckEl: HTMLElement | null;
	sleeveSrc: string;
	source: "hand" | "top";
	count?: number;
	handOrigins?: Array<{ rect: DOMRect; imageSrc?: string }>;
}): void {
	const { deckEl, sleeveSrc, source } = options;
	if (!deckEl || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
	const deckRect = deckEl.getBoundingClientRect();
	if (deckRect.width <= 0 || deckRect.height <= 0) return;

	const count = Math.max(1, Math.min(4, Number(options.count || options.handOrigins?.length || 1)));
	spawnDeckMicroBadge(deckEl, "Fundo do baralho", 860);

	if (source === "top") {
		for (let i = 0; i < count; i += 1) {
			const delay = i * 110;
			trackTimer(window.setTimeout(() => {
				const ghost = spawnTwoSidedGhost(deckRect, sleeveSrc, sleeveSrc, 10024 - i);
				// Step A: Slide out sideways from TOP of deck
				window.requestAnimationFrame(() => {
					ghost.style.transition = "transform 280ms cubic-bezier(.22, 1, .36, 1)";
					ghost.style.transform = "translate(-44px, -18px) rotate(-13deg) scale(1.05)";
				});
				// Step B: Deck lifts while card dives & tucks UNDER the bottom of deck
				pulseDeckLiftTuck(deckEl, 250);
				trackTimer(window.setTimeout(() => {
					ghost.style.zIndex = "10012";
					ghost.style.transition = "transform 340ms cubic-bezier(.32, .04, .24, 1), opacity 130ms ease 210ms, filter 300ms ease";
					ghost.style.transform = "translate(0px, 12px) rotate(2deg) scale(0.95)";
					ghost.style.filter = "brightness(0.72)";
					ghost.style.opacity = "0";
				}, 290));
				trackTimer(window.setTimeout(() => removeGhost(ghost), 660));
			}, delay));
		}
		return;
	}

	const origins = options.handOrigins && options.handOrigins.length
		? options.handOrigins
		: Array.from({ length: count }, () => ({ rect: deckRect, imageSrc: sleeveSrc }));

	origins.forEach((origin, i) => {
		const fromRect = origin.rect.width > 0 ? origin.rect : deckRect;
		const delay = i * 95;
		trackTimer(window.setTimeout(() => {
			const startImg = origin.imageSrc || sleeveSrc;
			const ghost = spawnTwoSidedGhost(fromRect, startImg, sleeveSrc, 10018 - i);
			const dxLip = (deckRect.left + deckRect.width / 2) - (fromRect.left + fromRect.width / 2) + 6;
			const dyLip = (deckRect.top + deckRect.height / 2 + 24) - (fromRect.top + fromRect.height / 2);
			const sx = (deckRect.width * 0.96) / Math.max(1, fromRect.width);
			const sy = (deckRect.height * 0.96) / Math.max(1, fromRect.height);

			// Step A (0..420ms): Arc from hand to the lower lip of the deck, flipping 180deg to reveal the sleeve back!
			window.requestAnimationFrame(() => {
				ghost.style.transition = "transform 420ms cubic-bezier(.22, 1, .36, 1)";
				ghost.style.transform = `translate(${dxLip}px, ${dyLip}px) perspective(700px) rotateZ(8deg) rotateY(180deg) scale(${sx}, ${sy})`;
			});

			// Step B (420..730ms): Deck lifts upward while card slides UNDER the bottom showing its sleeve back
			pulseDeckLiftTuck(deckEl, 360);
			trackTimer(window.setTimeout(() => {
				const dxUnder = (deckRect.left + deckRect.width / 2) - (fromRect.left + fromRect.width / 2);
				const dyUnder = (deckRect.top + deckRect.height / 2 + 4) - (fromRect.top + fromRect.height / 2);
				ghost.style.zIndex = "10010";
				ghost.style.transition = "transform 300ms cubic-bezier(.32, .04, .24, 1), opacity 130ms ease 170ms, filter 280ms ease";
				ghost.style.transform = `translate(${dxUnder}px, ${dyUnder}px) perspective(700px) rotateZ(0deg) rotateY(180deg) scale(${sx * 0.94}, ${sy * 0.94})`;
				ghost.style.filter = "brightness(0.72)";
				ghost.style.opacity = "0";
			}, 420));

			trackTimer(window.setTimeout(() => removeGhost(ghost), 750));
		}, delay));
	});
}

/**
 * Animates drawing 1+ cards from a deck pile into hand slots (~620ms per card).
 */
export function playDeckDrawFlightAnimation(options: {
	deckEl: HTMLElement | null;
	targetEls: HTMLElement[];
	sleeveSrc: string;
	faceUp: boolean;
	resolveFrontSrc?: (el: HTMLElement) => string;
	initialDelayMs?: number;
}): void {
	const { deckEl, targetEls, sleeveSrc, faceUp, resolveFrontSrc } = options;
	if (!deckEl || !targetEls.length || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
	const deckRect = deckEl.getBoundingClientRect();
	if (deckRect.width <= 0 || deckRect.height <= 0) return;

	const baseDelay = Math.max(0, Number(options.initialDelayMs || 0));
	for (const el of targetEls) {
		el.classList.remove("anim-draw");
		el.style.opacity = "0";
	}

	const totalMaxMs = baseDelay + targetEls.length * 145 + 780;
	trackTimer(window.setTimeout(() => {
		for (const el of targetEls) el.style.opacity = "";
	}, totalMaxMs));

	targetEls.forEach((targetEl, step) => {
		const delay = baseDelay + step * 140;
		const duration = 560;
		trackTimer(window.setTimeout(() => {
			const toRect = targetEl.getBoundingClientRect();
			if (toRect.width <= 0 || toRect.height <= 0) {
				targetEl.style.opacity = "";
				return;
			}
			const frontSrc = faceUp && resolveFrontSrc ? (resolveFrontSrc(targetEl) || sleeveSrc) : sleeveSrc;
			const ghost = spawnTwoSidedGhost(deckRect, frontSrc, sleeveSrc, 10025 + step);

			// Start showing the sleeve back (rotateY 180deg) as it peels off the top of the deck!
			ghost.style.transform = faceUp
				? "translate(-8px, -14px) perspective(750px) rotateY(180deg) scale(1.08)"
				: "translate(-8px, -14px) scale(1.08)";

			window.requestAnimationFrame(() => {
				const dx = (toRect.left + toRect.width / 2) - (deckRect.left + deckRect.width / 2);
				const dy = (toRect.top + toRect.height / 2) - (deckRect.top + deckRect.height / 2);
				const sx = toRect.width / Math.max(1, deckRect.width);
				const sy = toRect.height / Math.max(1, deckRect.height);
				ghost.style.transition = `transform ${duration}ms cubic-bezier(.22, 1, .36, 1)`;
				if (faceUp) {
					ghost.style.transform = `translate(${dx}px, ${dy}px) perspective(750px) rotateY(0deg) scale(${sx}, ${sy})`;
				} else {
					ghost.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
				}
			});

			trackTimer(window.setTimeout(() => {
				targetEl.style.opacity = "";
				removeGhost(ghost);
			}, duration));
		}, delay));
	});
}

/**
 * Full readable Mulligan Showcase right over the Battle Table:
 * 1) Selected cards flip & slide UNDER the bottom of #you-deck
 * 2) Replacement cards deal FROM the top of #you-deck into the BIG Mulligan fan so you clearly see them
 * 3) Both decks perform a visible riffle/cut shuffle
 * 4) The 5 fanned cards glide down into #youHand, followed by any Turn-1 draw!
 */
export function playMulliganShowcaseAnimation(options: {
	modalEl: HTMLElement | null;
	gridEl: HTMLElement | null;
	origins: MulliganCardOrigin[];
	postMulliganHand: string[];
	buildFanCard: (cardId: string, index: number, total: number) => HTMLElement;
	youDeckEl: HTMLElement | null;
	aiDeckEl: HTMLElement | null;
	youSleeveSrc: string;
	aiSleeveSrc: string;
	oppSwappedCount: number;
	getFinalHandEls: () => HTMLElement[];
	resolveFrontSrc: (el: HTMLElement) => string;
}): void {
	const {
		modalEl,
		gridEl,
		origins,
		postMulliganHand,
		buildFanCard,
		youDeckEl,
		aiDeckEl,
		youSleeveSrc,
		aiSleeveSrc,
		oppSwappedCount,
		getFinalHandEls,
		resolveFrontSrc
	} = options;

	if (!modalEl || !gridEl || !origins.length || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
		if (modalEl) {
			modalEl.classList.remove("is-resolving-mulligan");
			modalEl.style.display = "none";
		}
		return;
	}

	mulliganShowcaseActive = true;
	modalEl.classList.add("is-resolving-mulligan");
	modalEl.style.display = "flex";

	const fanFive = postMulliganHand.slice(0, 5);
	const swappedOrigins = origins.filter((item) => item.swapped && item.rect.width > 0);
	const keptCount = Math.max(0, Math.min(fanFive.length, origins.length - swappedOrigins.length));
	const swappedCount = swappedOrigins.length;

	// Hide swapped cards in the live Mulligan fan immediately as ghosts take over
	const initialFanEls = Array.from(gridEl.querySelectorAll<HTMLElement>(":scope > .card"));
	origins.forEach((item, idx) => {
		if (item.swapped && initialFanEls[idx]) {
			initialFanEls[idx].style.opacity = "0";
		}
	});

	let cursorMs = 0;

	// Stage 1: Selected cards tuck under #you-deck (and opponent's under #ai-deck)
	if (swappedCount > 0) {
		playPutCardBottomDeckAnimation({
			deckEl: youDeckEl,
			sleeveSrc: youSleeveSrc,
			source: "hand",
			count: swappedCount,
			handOrigins: swappedOrigins.map((o) => ({ rect: o.rect, imageSrc: o.imageSrc }))
		});
	}
	if (oppSwappedCount > 0 && aiDeckEl) {
		const aiHandEl = document.getElementById("aiHand");
		const aiRect = aiHandEl?.getBoundingClientRect();
		playPutCardBottomDeckAnimation({
			deckEl: aiDeckEl,
			sleeveSrc: aiSleeveSrc,
			source: aiRect && aiRect.width > 0 ? "hand" : "top",
			count: Math.min(3, oppSwappedCount),
			handOrigins: aiRect && aiRect.width > 0
				? Array.from({ length: Math.min(3, oppSwappedCount) }, () => ({
					rect: new DOMRect(aiRect.left + aiRect.width / 2 - 28, aiRect.top, 56, 78),
					imageSrc: aiSleeveSrc
				}))
				: undefined
		});
	}

	if (swappedCount > 0) {
		cursorMs = 760 + (swappedCount - 1) * 95;

		// Stage 2: Rebuild big Mulligan fan with post-mulligan 5 cards and deal new ones from #you-deck into the BIG fan!
		trackTimer(window.setTimeout(() => {
			gridEl.innerHTML = "";
			const newFanTargets: HTMLElement[] = [];
			fanFive.forEach((cardId, idx) => {
				const cardEl = buildFanCard(cardId, idx, fanFive.length);
				if (idx >= keptCount) {
					cardEl.style.opacity = "0";
					newFanTargets.push(cardEl);
				}
				gridEl.appendChild(cardEl);
			});

			playDeckDrawFlightAnimation({
				deckEl: youDeckEl,
				targetEls: newFanTargets,
				sleeveSrc: youSleeveSrc,
				faceUp: true,
				resolveFrontSrc
			});
		}, cursorMs));

		cursorMs += 620 + Math.max(0, fanFive.length - keptCount - 1) * 140;
	} else {
		cursorMs = 120;
	}

	// Stage 3: Both decks visibly shuffle while player clearly reads their 5-card Mulligan fan!
	trackTimer(window.setTimeout(() => {
		playDeckShuffleAnimation(youDeckEl, youSleeveSrc);
		if (aiDeckEl) playDeckShuffleAnimation(aiDeckEl, aiSleeveSrc);
	}, cursorMs));

	cursorMs += 880;

	// Stage 4: Glide all 5 big fanned cards smoothly down into #youHand, close modal, and deal Turn-1 draw!
	trackTimer(window.setTimeout(() => {
		const currentFanCards = Array.from(gridEl.querySelectorAll<HTMLElement>(":scope > .card"));
		const fanSnapshots = currentFanCards.map((el) => ({
			rect: el.getBoundingClientRect(),
			src: resolveFrontSrc(el)
		}));

		modalEl.classList.remove("is-resolving-mulligan");
		modalEl.style.display = "none";
		mulliganShowcaseActive = false;

		const finalHandEls = getFinalHandEls();
		for (const el of finalHandEls) {
			el.classList.remove("anim-draw");
			el.style.opacity = "0";
		}

		const glideCount = Math.min(fanSnapshots.length, finalHandEls.length);
		for (let i = 0; i < glideCount; i += 1) {
			const snap = fanSnapshots[i];
			const targetEl = finalHandEls[i];
			const toRect = targetEl.getBoundingClientRect();
			if (snap.rect.width <= 0 || toRect.width <= 0) {
				targetEl.style.opacity = "";
				continue;
			}
			const faceImg = snap.src || resolveFrontSrc(targetEl);
			const ghost = spawnTwoSidedGhost(snap.rect, faceImg, youSleeveSrc, 10020 + i);
			const duration = 420;
			window.requestAnimationFrame(() => {
				const dx = (toRect.left + toRect.width / 2) - (snap.rect.left + snap.rect.width / 2);
				const dy = (toRect.top + toRect.height / 2) - (snap.rect.top + snap.rect.height / 2);
				const sx = toRect.width / Math.max(1, snap.rect.width);
				const sy = toRect.height / Math.max(1, snap.rect.height);
				ghost.style.transition = `transform ${duration}ms cubic-bezier(.22, 1, .36, 1)`;
				ghost.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
			});
			trackTimer(window.setTimeout(() => {
				targetEl.style.opacity = "";
				removeGhost(ghost);
			}, duration));
		}

		// Any extra cards beyond the 5 Mulligan cards (e.g., Turn 1 draw!) deal out from #you-deck!
		const extraTurnDraws = finalHandEls.slice(glideCount);
		if (extraTurnDraws.length > 0) {
			playDeckDrawFlightAnimation({
				deckEl: youDeckEl,
				targetEls: extraTurnDraws,
				sleeveSrc: youSleeveSrc,
				faceUp: true,
				resolveFrontSrc,
				initialDelayMs: 260
			});
		}

		if (deferredTurnBanner !== null) {
			const pending = deferredTurnBanner;
			deferredTurnBanner = null;
			trackTimer(window.setTimeout(() => showTurnBanner(pending.isMyTurn, pending.customText), 240));
		}
	}, cursorMs));
}
