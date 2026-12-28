/* Responsibility: wire Match UI with Colyseus network. This is the only place combining UI + NET. */

import { bindMatchHandlers, connectClient, joinMatchById, resolveSpectatorRoomId } from "../net/mp";
import { animateCardTransfer, animateEl, bindAttackTargetHover, setChosenReady, setupAttackArrow, startAttackArrow, stopAttackArrow } from "../animations/animationHelpers";
import { createCombatPresentation } from "../animations/combatPresentation";
import {
	initTableFeedback,
	isCardFlashActive,
	isMulliganShowcaseRunning,
	playDeckDrawFlightAnimation,
	playDeckShuffleAnimation,
	playMulliganShowcaseAnimation,
	playPutCardBottomDeckAnimation,
	playTurnSfx,
	runAfterCardFlash,
	showCardActivationFlash,
	showTurnBanner,
	type MulliganCardOrigin
} from "../ui/tableFeedback";
import { getInitiativeDiceSettledState, resolveDieFiliation, syncInitiativeDice3D, type DieFiliation } from "../ui/initiativeDice3d";
import { getGameInputs, log, logText, renderButtonRow } from "../ui/gameView";
import { setupBoardScale } from "../ui/boardScale";
import { setupArenaSlots } from "../ui/arenaSlots";
import { layoutEquipment } from "../ui/equipmentLayout";
import { layoutOpponentHand, layoutPlayerHand } from "../ui/handLayout";
import { canChooseOnField, createEquipmentCarrierPreview, createFieldChoiceController, getFieldChoiceKind } from "../ui/fieldChoices";
import { getAvatarId, getDisplayName } from "../ui/profile";
import { createMobileCardInspect, type MobileInspectCard } from "../ui/mobileCardInspect";
import { renderCardRulesText } from "../ui/cardRulesText";
import { resolveHttpBase, resolveServerEndpoint } from "../config/runtime";
import { canAttackCardQuiet, canAttackTargetQuiet, endAttackCleanup, resolveAttackOn, selectAttacker, type AttackSelection, type AttackTarget as BattleTarget, type BattleCard, type BattleRuntime, type BattleSide } from "../game/battle";

type CardDef = {
	name: string;
	key?: string;
	aliases?: string[];
	keywords?: string[];
	img?: string;
	kind?: string;
	effect?: string;
	effectA?: string;
	effectB?: string;
	escolha1?: boolean;
	cost?: number;
	tipo?: string;
	classe?: string;
	filiacao?: string;
	hp?: number;
	atkBonus?: number;
	damage?: number;
	ac?: number;
	description?: string;
	descricao?: string;
	text?: string;
};

type InspectorLane = NonNullable<InspectorView["lane"]>;

type InspectorView = {
	cardId: string;
	side?: BattleSide;
	lane?: "hand" | "field" | "support" | "leader" | "env" | "deck" | "grave" | "banished";
	index?: number | null;
};

const view = getGameInputs();
setupBoardScale();
setupArenaSlots();
setupAttackArrow();
initTableFeedback();
setupMobilePreviewToggle();
const mobileCardInspect = createMobileCardInspect();

const AVATAR_PATHS: Record<string, string> = {
	"chosen:valbrak": "/avatars/chosens/valbrak.png",
	"chosen:katsu": "/avatars/chosens/katsu.png",
	"chosen:leafae": "/avatars/chosens/leafae.png",
	"chosen:ademais": "/avatars/chosens/ademais.png",
	"filiacao:arcana": "/avatars/filiaçoes/arcano.png",
	"filiacao:marcial": "/avatars/filiaçoes/marcial.png",
	"filiacao:religioso": "/avatars/filiaçoes/religioso.png",
	"filiacao:sombras": "/avatars/filiaçoes/sombras1.png"
};

const previousLaneCards: Record<"you-field" | "ai-field" | "you-support" | "ai-support", string[]> = {
	"you-field": [],
	"ai-field": [],
	"you-support": [],
	"ai-support": []
};

const pendingLanePileFlights: Record<"you-field" | "ai-field" | "you-support" | "ai-support", Map<string, number>> = {
	"you-field": new Map<string, number>(),
	"ai-field": new Map<string, number>(),
	"you-support": new Map<string, number>(),
	"ai-support": new Map<string, number>()
};

const previousHandCards: Record<"youHand" | "aiHand", string[]> = {
	"youHand": [],
	"aiHand": []
};

type HandTransferSnapshot = {
	cardId: string;
	originRect: DOMRect;
	imageSrc: string;
};

type LaneTransferSnapshot = {
	cardId: string;
	originRect: DOMRect;
	imageSrc: string;
	zoneId: "you-field" | "ai-field" | "you-support" | "ai-support";
};

const cardDefs = (window as Window & { CARD_DEFS?: CardDef[] }).CARD_DEFS ?? [];
const cardLookup = new Map<string, CardDef>();
const CARD_BACK_ASSET = "ui/layout-background.ai.png";
const ASSET_CACHE_VERSION = "2026-12-22-frame-63x88";
const MULLIGAN_TIMEOUT_MS = 40_000;
const MATCH_RECONNECT_MAX_ATTEMPTS = 15;
const MOBILE_PREVIEW_FAB_POSITION_KEY = "mytragor_mobile_preview_fab_position";
const SLEEVE_ASSET_BY_KEY: Record<string, string> = {
	"sleeve-arcano": "/assets/acessorios/sleeve/sleeve Arcano.png",
	"sleeve-marcial": "/assets/acessorios/sleeve/sleeve Marcial.png",
	"sleeve-religioso": "/assets/acessorios/sleeve/sleeve religioso.png",
	"sleeve-sombras": "/assets/acessorios/sleeve/sleeve sombras.png"
};
const PLAYMAT_ASSET_BY_KEY: Record<string, string> = {
	"mytragor-classic": "/assets/playmat/playmat-base.png",
	"playmat-executor": "/assets/acessorios/playmat/playmat executor.png",
	"playmat-leao-rei-sagrado": "/assets/acessorios/playmat/playmat leão rei sagrado.png",
	"playmat-livro-arcano": "/assets/acessorios/playmat/playmat livro arcano.png",
	"playmat-sede-de-vinganca": "/assets/acessorios/playmat/playmat sede de vingança.png"
};

function resolveSleeveAsset(sleeveKey: unknown): string {
	return SLEEVE_ASSET_BY_KEY[String(sleeveKey || "").trim()] || CARD_BACK_ASSET;
}

function cardBackAssetForSide(side: BattleSide): string {
	return side === "you" ? resolveSleeveAsset(currentMySleeve) : resolveSleeveAsset(currentEnemySleeve);
}

function resolvePlaymatBackground(playmatKey: unknown): string {
	const normalized = String(playmatKey || "").trim();
	if (normalized === "no-playmat") return "none";
	const asset = PLAYMAT_ASSET_BY_KEY[normalized] || PLAYMAT_ASSET_BY_KEY["mytragor-classic"];
	return `url('${asset}')`;
}

function applyArenaPlaymats(): void {
	const myArena = document.getElementById("youArena") as HTMLElement | null;
	const enemyArena = document.getElementById("opArena") as HTMLElement | null;
	if (myArena) myArena.style.setProperty("--arena-playmat", resolvePlaymatBackground(currentMyPlaymat));
	if (enemyArena) enemyArena.style.setProperty("--arena-playmat", resolvePlaymatBackground(currentEnemyPlaymat));
}

function envAliasesForCard(card: CardDef): string[] {
	const normalizedName = normalizeCardId(String(card?.name || ""));
	if (normalizedName === "tempestadearcana") return ["tempestadearcana", "tempestadearcanaenv"];
	if (normalizedName === "camposensanguentados") return ["camposensanguentados", "campoensanguentado", "camposbg"];
	if (normalizedName === "caminhodassombras") return ["caminhosdassombras", "caminhodassombras"];
	if (normalizedName === "catedralensolarada") return ["catedralensolarada"];
	return [];
}

for (const card of cardDefs) {
	if (!card?.name) continue;
	const imgRaw = String(card.img || "");
	const imgClean = pathNoAssetsPrefix(imgRaw);
	const imgFile = imgRaw.split("/").pop() || "";
	const imgBase = imgFile.replace(/\.[a-z]+$/i, "");
	const imgStem = basenameCardKey(imgRaw);
	const keys = [
		card.name,
		card.key || "",
		...(Array.isArray(card.aliases) ? card.aliases : []),
		imgBase,
		imgStem,
		basenameNoExt(imgClean),
		basenameCardKey(imgClean),
		imgFile,
		imgRaw,
		imgClean,
		`/${imgRaw}`,
		`/${imgClean}`,
		...envAliasesForCard(card)
	];
	for (const key of keys) {
		const normalized = normalizeCardId(key);
		if (normalized && !cardLookup.has(normalized)) cardLookup.set(normalized, card);
	}
}

let client: any = null;
let room: any = null;
let slot: "p1" | "p2" | null = null;
let roomId: string | null = null;
let selfSessionId: string | null = null;
let isSpectator = false;
let spectatorMatchRoomId: string | null = null;
let spectatorReconnectAttempts = 0;
let spectatorReconnectTimer: number | null = null;
let matchReconnectAttempts = 0;
let matchReconnectTimer: number | null = null;
let reconnectOverlayHideTimer: number | null = null;
let matchReconnectionToken = "";
let selectedHandCardId: string | null = null;
let selectedInspectorView: InspectorView | null = null;
let hoveredInspectorView: InspectorView | null = null;
let selectedAttackerPos: number | null = null;
let selectedTargetType: "leader" | "ally" = "leader";
let selectedTargetPos: number | null = null;
let pendingAttackConfirmPos: number | null = null;
let isJoining = false;
let currentPhase = "INITIAL";
let isMatchFinished = false;
let isMyTurn = false;
let currentMyField: string[] = [];
const fieldActivationReady = new Map<number, string>();
let currentMyFieldHp: number[] = [];
let currentMyFieldAtkTemp: number[] = [];
let currentMyFieldAtkPerm: number[] = [];
let currentMyFieldAcPerm: number[] = [];
let currentMyFieldBlessing: number[] = [];
let currentMyFieldBloodMarks: number[] = [];
let currentMyFieldVitalMarks: number[] = [];
let currentEnemyField: string[] = [];
let currentEnemyFieldHp: number[] = [];
let currentEnemyFieldAtkTemp: number[] = [];
let currentEnemyFieldAtkPerm: number[] = [];
let currentEnemyFieldAcPerm: number[] = [];
let currentEnemyFieldBlessing: number[] = [];
let currentEnemyFieldBloodMarks: number[] = [];
let currentEnemyFieldVitalMarks: number[] = [];
let currentMySupport: string[] = [];
let currentEnemySupport: string[] = [];
let currentMySupportAttach: number[] = [];
let currentEnemySupportAttach: number[] = [];
let currentMySupportCounters: number[] = [];
let currentEnemySupportCounters: number[] = [];
let currentMyEnv: string | null = null;
let currentEnemyEnv: string | null = null;
let currentMyLeader = "";
let currentEnemyLeader = "";
let currentMyLeaderTapped = false;
let currentEnemyLeaderTapped = false;
let currentMyLeaderHp = 0;
let currentEnemyLeaderHp = 0;
let currentMyLeaderBlessing = 0;
let currentEnemyLeaderBlessing = 0;
let currentMyLeaderVitalMarks = 0;
let currentEnemyLeaderVitalMarks = 0;
let currentMyLeaderSpiderMarks = 0;
let currentEnemyLeaderSpiderMarks = 0;
let currentMySleeve = "";
let currentEnemySleeve = "";
let currentMyPlaymat = "";
let currentEnemyPlaymat = "";
let currentMyFragments = 0;
let currentEnemyFragments = 0;
let currentMyHand: string[] = [];
let currentMyDeck: string[] = [];
let currentEnemyDeck: string[] = [];
let currentMyGrave: string[] = [];
let currentEnemyGrave: string[] = [];
let currentMyBanished: string[] = [];
let currentEnemyBanished: string[] = [];
let mulliganSubmitted = false;
const mulliganSelectedIndexes = new Set<number>();
let activeMulliganTimer: number | null = null;
let currentMulliganDeadlineAt = 0;
let activeChoiceId: string | null = null;
let activeChoiceTimer: number | null = null;
let activeWaitingTimer: number | null = null;
let activeChoiceHighlightedElements: HTMLElement[] = [];
let activeChoiceIsMinimized = false;
let activeChoiceTitleText = "Escolha pendente";
const fieldChoices = createFieldChoiceController(resolveChoiceHighlightElement, optionId => {
	if (!room || !activeChoiceId) return;
	room.send("effect_choice_submit", { choiceId: activeChoiceId, optionId });
	hideCardChoiceModal(false);
}, () => hideCardChoiceModal(true), describeEquipmentChoice, resolveEquipmentChoiceCarrier);
const modalEquipmentTargets = new Map<HTMLElement, Parameters<typeof describeEquipmentChoice>[0]>();
const modalEquipmentGrid = document.getElementById("cardChoiceGrid");
const modalEquipmentPreview = modalEquipmentGrid ? createEquipmentCarrierPreview(modalEquipmentGrid, target => {
	for (const [equipment, option] of modalEquipmentTargets) {
		if (!equipment.contains(target)) continue;
		const carrier = resolveEquipmentChoiceCarrier(option);
		if (carrier) return { equipment, carrier };
	}
	return null;
}) : null;
let pendingFieldChoicePayload: Parameters<typeof fieldChoices.show>[0] | null = null;
let activePileSide: BattleSide = "you";
let activePileWhich: "deck" | "grave" | "banished" = "deck";
let myTurnCount = 0;
let enemyTurnCount = 0;
function syncTurnCounts(turn: number, starterSlot: string): void {
	const first = Math.ceil(turn / 2);
	const second = Math.floor(turn / 2);
	myTurnCount = starterSlot === slot ? first : second;
	enemyTurnCount = starterSlot === slot ? second : first;
}
let lastMatchEndSeq = -1;
let revealHideTimer: number | null = null;
const clientDiagnosticRunId = typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let clientDiagnosticLastTick = performance.now();
let clientDiagnosticMaxFrameGapMs = 0;
let clientDiagnosticLastHeartbeatAt = 0;

function reportClientDiagnostic(event: string, detail = "", closeCode?: number): void {
	if (!roomId || !selfSessionId) return;
	const endpoint = view.endpointEl?.value.trim() || resolveServerEndpoint(window.location.search);
	const memory = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
	const payload = {
		roomId,
		sessionId: selfSessionId,
		runId: clientDiagnosticRunId,
		event,
		clientTimestamp: Date.now(),
		visibility: document.visibilityState,
		online: navigator.onLine,
		domNodes: document.getElementsByTagName("*").length,
		heapMb: Number.isFinite(Number(memory?.usedJSHeapSize)) ? Math.round(Number(memory?.usedJSHeapSize) / 1024 / 1024) : null,
		frameGapMs: Math.round(clientDiagnosticMaxFrameGapMs),
		closeCode: Number.isFinite(Number(closeCode)) ? Number(closeCode) : null,
		detail
	};
	void fetch(`${resolveHttpBase(endpoint)}/client-diagnostics`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(payload),
		keepalive: true
	}).catch(() => {});
}

window.setInterval(() => {
	const now = performance.now();
	const frameGapMs = Math.max(0, now - clientDiagnosticLastTick - 1000);
	clientDiagnosticLastTick = now;
	clientDiagnosticMaxFrameGapMs = Math.max(clientDiagnosticMaxFrameGapMs, frameGapMs);
	if (frameGapMs >= 4000) reportClientDiagnostic("main_thread_stall", `gap=${Math.round(frameGapMs)}ms`);
	if (Date.now() - clientDiagnosticLastHeartbeatAt >= 10_000) {
		clientDiagnosticLastHeartbeatAt = Date.now();
		reportClientDiagnostic("heartbeat");
		clientDiagnosticMaxFrameGapMs = 0;
	}
}, 1000);

window.addEventListener("pagehide", () => reportClientDiagnostic("pagehide"));
window.addEventListener("offline", () => reportClientDiagnostic("offline"));
window.addEventListener("online", () => reportClientDiagnostic("online"));
document.addEventListener("visibilitychange", () => reportClientDiagnostic(`visibility_${document.visibilityState}`));
window.addEventListener("error", (event) => reportClientDiagnostic("window_error", event.message || "unknown error"));
window.addEventListener("unhandledrejection", (event) => reportClientDiagnostic("unhandled_rejection", String(event.reason || "unknown rejection")));

let bypassFlashDefer = false;

function flashPlayedCard(msg: any): void {
	const cardId = String(msg?.cardId || msg?.card?.id || "").trim();
	if (!cardId) return;
	const card = resolveCard(cardId);
	if (!card?.img) return;
	const kind = getCardKind(cardId);
	const side = sideFromServerSlot((msg?.slot || "") as "p1" | "p2");
	const tone = kind === "spell" ? "spell"
		: kind === "truque" ? "trick"
		: kind === "env" ? "env"
		: side === "ai" ? "enemy"
		: "gold";
	const label = kind === "spell" ? "Magia"
		: kind === "truque" ? "Truque"
		: kind === "env" ? "Ambiente"
		: kind === "equip" ? "Equipamento"
		: "Invocação";
	showCardActivationFlash({
		cardId,
		name: card.name || cardId,
		imageSrc: asThumbnailAssetPath(card.img),
		label,
		tone,
		deferState: kind !== "ally"
	});
}

function animateChosenPowerActivation(side: BattleSide): void {
	const leaderSlotId = side === "you" ? "you-leader" : "ai-leader";
	animateEl(document.querySelector(`#${leaderSlotId} > .card`), "anim-power");
	if (side === "you") animateEl(view.btnLeaderPower, "anim-power");
	const leaderId = side === "you" ? currentMyLeader : currentEnemyLeader;
	const leader = leaderId ? resolveCard(leaderId) : null;
	if (leader?.img) {
		showCardActivationFlash({
			cardId: leaderId,
			name: leader.name || leaderId,
			imageSrc: asThumbnailAssetPath(leader.img),
			label: "Poder do Escolhido",
			tone: "power"
		});
	}
}

function animatePileEntryIfNeeded(slotId: string, previousCards: string[], nextCards: string[]): void {
	if (nextCards.length <= previousCards.length) return;
	const slotEl = document.getElementById(slotId);
	if (!slotEl) return;
	animateEl(slotEl.querySelector(":scope > .deckVisualCard:last-of-type"), "anim-pile-in");
	animateEl(slotEl.querySelector(":scope > .slotCount"), "anim-pile-in");
}

const tappedBySide: Record<BattleSide, Set<number>> = {
	you: new Set<number>(),
	ai: new Set<number>()
};

const tappedLeaderBySide: Record<BattleSide, boolean> = {
	you: false,
	ai: false
};

const untapPulseBySide: Record<BattleSide, boolean> = {
	you: false,
	ai: false
};

const justUntappedBySide: Record<BattleSide, Set<number>> = {
	you: new Set<number>(),
	ai: new Set<number>()
};

const justUntappedLeaderBySide: Record<BattleSide, boolean> = {
	you: false,
	ai: false
};

const publicPlayerNames: Record<"p1" | "p2", string> = {
	p1: "Jogador 1",
	p2: "Jogador 2"
};

const summonedBySide: Record<BattleSide, Set<number>> = {
	you: new Set<number>(),
	ai: new Set<number>()
};

function sideFromServerSlot(serverSlot: "p1" | "p2" | null): BattleSide | null {
	if (!slot || !serverSlot) return null;
	if (serverSlot === slot) return "you";
	return "ai";
}

const combatPresentation = createCombatPresentation((serverSlot, pos) => {
	const side = sideFromServerSlot(serverSlot);
	return side ? document.getElementById(pos < 0 ? `${side}-leader` : `${side}-ally-${pos}`) : null;
});

function currentBattlePhase(): string {
	return String(currentPhase || "INITIAL").toUpperCase() === "COMBAT" ? "battle" : "other";
}

function ownerLabel(serverSlotRaw: string): string {
	if (isSpectator) return serverSlotRaw === "p2" ? publicPlayerNames.p2 : publicPlayerNames.p1;
	const side = sideFromServerSlot((serverSlotRaw || "") as "p1" | "p2");
	return side === "you" ? "Você" : "Oponente";
}

function cardHasFiliation(cardId: string, expected: string): boolean {
	const card = resolveCard(cardId);
	const probe = normalizeKind(expected);
	const source = normalizeKind(`${String(card?.filiacao || "")} ${String(card?.classe || "")}`);
	return !!probe && source.includes(probe);
}

function isShadowPenaltyEnvCard(cardId: string | null | undefined): boolean {
	const card = resolveCard(String(cardId || ""));
	if (String(card?.effect || "") === "sombra_penalty") return true;
	const normalized = normalizeCardId(String(card?.name || cardId || ""));
	return normalized === "caminhodassombras" || normalized === "caminhosdassombras" || normalized === "caminhosperigosos";
}

function hasShadowPenaltyForPlayer(playerState: any, leaderId: string, ownEnv: string | null, enemyEnv: string | null): boolean {
	if (!isShadowPenaltyEnvCard(ownEnv) && !isShadowPenaltyEnvCard(enemyEnv)) return false;
	if (cardHasFiliation(leaderId, "Sombras")) return false;
	return !normalizeKind(String(playerState?.filiacao || "")).includes("sombras");
}

type VictoryView = {
	title: string;
	text: string;
	mode: "win" | "lose" | "neutral";
};

type VictoryArtwork = {
	src: string;
	credit: string;
};

function victoryBannerForLeader(mode: "win" | "lose" | "neutral"): VictoryArtwork | null {
	if (mode !== "win") return null;
	const leader = resolveCard(currentMyLeader);
	const probes = [
		currentMyLeader,
		String(leader?.name || ""),
		String(leader?.img || ""),
		basenameCardKey(String(leader?.img || ""))
	]
		.map((value) => normalizeCardId(value))
		.filter(Boolean);
	if (probes.some((value) => value.includes("valbrak"))) {
		return { src: "win_lose/valbrakvitoria.png", credit: "Ilustração de IlustreVick" };
	}
	if (probes.some((value) => value.includes("katsu"))) {
		return { src: "win_lose/katsuvitoria.png", credit: "Ilustração de Artur Broher" };
	}
	if (probes.some((value) => value.includes("leafae"))) {
		return { src: "win_lose/leafaevitoria.png", credit: "Ilustração de Katarina Banffy" };
	}
	if (probes.some((value) => value.includes("ademais"))) {
		return { src: "win_lose/Ademaisvitoria.jpg", credit: "Ilustração de Jeferson Cordeiro" };
	}
	if (probes.some((value) => value.includes("ranza"))) {
		return { src: "win_lose/Ranzavitoria.png", credit: "Ilustração de Artur Bohrer" };
	}
	return null;
}

function describeMatchEnded(msg: any): VictoryView {
	const winnerSlot = String(msg?.winner || "");
	const loserSlot = String(msg?.loser || "");
	const reason = String(msg?.reason || "hp_zero");
	const winner = ownerLabel(winnerSlot);
	if (isSpectator) {
		if (reason === "deckout") return { title: "Fim de jogo", text: `${winner} venceu porque o adversário tentou comprar carta com o deck vazio.`, mode: "neutral" };
		if (reason === "inactivity") return { title: "Fim de jogo", text: `${winner} venceu por inatividade do adversário.`, mode: "neutral" };
		if (reason === "opponent_left") return { title: "Fim de jogo", text: `${winner} venceu porque o adversário saiu da sala.`, mode: "neutral" };
		if (reason === "concede") return { title: "Fim de jogo", text: `${winner} venceu porque o adversário concedeu a partida.`, mode: "neutral" };
		return { title: "Fim de jogo", text: `${winner} venceu ao reduzir a vida do Escolhido adversário a zero.`, mode: "neutral" };
	}
	const youWon = !!slot && winnerSlot === slot;
	const youLost = !!slot && loserSlot === slot;
	const title = youWon ? "Você ganhou" : youLost ? "Você perdeu" : "Fim de jogo";
	if (reason === "deckout") {
		if (youWon) return { title, text: "Você ganhou porque o oponente tentou comprar carta com o deck vazio.", mode: "win" };
		if (youLost) return { title, text: "Você perdeu porque tentou comprar carta com o deck vazio.", mode: "lose" };
		return { title, text: "A partida terminou por deck vazio.", mode: "neutral" };
	}
	if (reason === "inactivity") {
		if (youWon) return { title, text: "Você ganhou por inatividade do oponente.", mode: "win" };
		if (youLost) return { title, text: "Você perdeu por inatividade.", mode: "lose" };
		return { title, text: "A partida terminou por inatividade.", mode: "neutral" };
	}
	if (reason === "opponent_left") {
		if (youWon) return { title, text: "Você ganhou porque o oponente saiu da sala.", mode: "win" };
		if (youLost) return { title, text: "Você perdeu porque saiu da sala.", mode: "lose" };
		return { title, text: "A partida terminou porque um jogador saiu da sala.", mode: "neutral" };
	}
	if (reason === "concede") {
		if (youWon) return { title, text: "Você venceu porque o oponente concedeu a partida.", mode: "win" };
		if (youLost) return { title, text: "Você concedeu a partida.", mode: "lose" };
		return { title, text: `${winner} venceu porque o adversário concedeu a partida.`, mode: "neutral" };
	}
	if (youWon) return { title, text: "Você venceu ao reduzir a vida do Escolhido inimigo a zero.", mode: "win" };
	if (youLost) return { title, text: "Você perdeu porque a vida do seu Escolhido chegou a zero.", mode: "lose" };
	return { title, text: `${winner} venceu a partida.`, mode: "neutral" };
}

function showVictory(viewState: VictoryView): void {
	const modal = document.getElementById("victoryModal") as HTMLElement | null;
	const titleEl = document.getElementById("victoryTitle");
	const textEl = document.getElementById("victoryText");
	const imageWrapEl = document.getElementById("victoryMedia") as HTMLElement | null;
	const imageEl = document.getElementById("victoryImage") as HTMLImageElement | null;
	const creditEl = document.getElementById("victoryIllustrationCredit") as HTMLElement | null;
	if (!modal || !titleEl || !textEl || !imageWrapEl || !imageEl || !creditEl) return;
	const artwork = victoryBannerForLeader(viewState.mode);
	titleEl.textContent = viewState.title;
	textEl.textContent = viewState.text;
	if (artwork) {
		imageEl.onerror = null;
		imageEl.src = asAssetPath(artwork.src);
		imageEl.alt = `${viewState.title} - arte do Escolhido`;
		creditEl.textContent = artwork.credit;
		creditEl.hidden = false;
		imageWrapEl.style.display = "block";
	}
	else {
		imageEl.removeAttribute("src");
		imageEl.alt = "";
		creditEl.textContent = "";
		creditEl.hidden = true;
		imageWrapEl.style.display = "none";
	}
	modal.style.display = "flex";
}

function hideVictory(): void {
	const modal = document.getElementById("victoryModal") as HTMLElement | null;
	if (modal) modal.style.display = "none";
	const imageEl = document.getElementById("victoryImage") as HTMLImageElement | null;
	if (imageEl) imageEl.removeAttribute("src");
}

function ensureRevealModal(): { modal: HTMLElement; title: HTMLElement; text: HTMLElement; img: HTMLImageElement } | null {
	let modal = document.getElementById("topRevealModal") as HTMLElement | null;
	if (!modal) {
		modal = document.createElement("div");
		modal.id = "topRevealModal";
		modal.style.position = "fixed";
		modal.style.inset = "0";
		modal.style.display = "none";
		modal.style.alignItems = "center";
		modal.style.justifyContent = "center";
		modal.style.background = "rgba(0,0,0,0.58)";
		modal.style.zIndex = "1200";
		const box = document.createElement("div");
		box.style.width = "min(90vw, 440px)";
		box.style.maxHeight = "88dvh";
		box.style.background = "#141821";
		box.style.border = "1px solid rgba(255,255,255,.12)";
		box.style.borderRadius = "12px";
		box.style.padding = "16px";
		box.style.boxShadow = "0 16px 48px rgba(0,0,0,.45)";
		box.style.display = "grid";
		box.style.gap = "10px";
		box.style.overflowY = "auto";
		const title = document.createElement("div");
		title.id = "topRevealTitle";
		title.style.fontSize = "16px";
		title.style.fontWeight = "700";
		const text = document.createElement("div");
		text.id = "topRevealText";
		text.style.fontSize = "13px";
		text.style.lineHeight = "1.4";
		text.style.whiteSpace = "pre-wrap";
		text.style.opacity = "0.92";
		const img = document.createElement("img");
		img.id = "topRevealImg";
		img.style.width = "180px";
		img.style.margin = "0 auto";
		img.style.borderRadius = "10px";
		img.style.border = "1px solid rgba(255,255,255,.12)";
		const close = document.createElement("button");
		close.type = "button";
		close.className = "primary";
		close.textContent = "Fechar";
		close.onclick = () => hideRevealModal();
		box.appendChild(title);
		box.appendChild(text);
		box.appendChild(img);
		box.appendChild(close);
		modal.appendChild(box);
		document.body.appendChild(modal);
	}
	const title = document.getElementById("topRevealTitle") as HTMLElement | null;
	const text = document.getElementById("topRevealText") as HTMLElement | null;
	const img = document.getElementById("topRevealImg") as HTMLImageElement | null;
	if (!modal || !title || !text || !img) return null;
	return { modal, title, text, img };
}

function hideRevealModal(): void {
	const modal = document.getElementById("topRevealModal") as HTMLElement | null;
	if (modal) modal.style.display = "none";
	if (revealHideTimer) {
		window.clearTimeout(revealHideTimer);
		revealHideTimer = null;
	}
}

function showRevealCardModal(payload: { cardId: string; ownerSlot: string; sourceCardId: string }, addition = false): void {
	const ui = ensureRevealModal();
	if (!ui) return;
	const cardId = String(payload?.cardId || "");
	if (!cardId) return;
	const card = resolveCard(cardId);
	const owner = ownerLabel(String(payload?.ownerSlot || ""));
	const source = String(payload?.sourceCardId || "Carta");
	const details = [
		String(card?.tipo || "").trim(),
		typeof card?.cost === "number" ? `Custo ${card.cost}` : "",
		card?.filiacao ? `Filiação ${card.filiacao}` : ""
	].filter(Boolean).join(" • ");
	const description = String(card?.text || card?.description || "Sem descrição.").trim();
	ui.title.textContent = addition ? `Carta adicionada à mão • ${owner}` : `Topo revelado de ${owner}`;
	ui.text.textContent = [source, card?.name || cardId, details, description].filter(Boolean).join("\n");
	setThumbnailSource(ui.img, card?.img || CARD_BACK_ASSET);
	ui.img.alt = card?.name || cardId;
	ui.modal.style.display = "flex";
	if (revealHideTimer) window.clearTimeout(revealHideTimer);
	revealHideTimer = window.setTimeout(() => hideRevealModal(), addition ? 4_000 : 15_000);
}

function diaryCardPlayed(msg: any): void {
	const owner = ownerLabel(String(msg?.slot || ""));
	const cardId = String(msg?.cardId || "");
	const lane = String(msg?.lane || "");
	const cardKind = getCardKind(cardId);
	if (lane === "field") {
		const pos = Number(msg?.targetPos);
		const posText = Number.isInteger(pos) && pos >= 0 ? ` no slot ${pos + 1}` : "";
		logText(`📘 ${owner} invocou aliado ${cardId}${posText}.`);
		return;
	}
	if (lane === "grave" && (cardKind === "spell" || cardKind === "truque")) {
		const tipo = cardKind === "spell" ? "magia" : "truque";
		logText(`✨ ${owner} ativou ${tipo} ${cardId}.`);
		return;
	}
	if (lane === "env") {
		logText(`🌍 ${owner} ativou ambiente ${cardId}.`);
	}
}

function diaryAttackResolved(msg: any): void {
	const owner = ownerLabel(String(msg?.attackerSlot || ""));
	const attacker = String(msg?.attackerName || msg?.attackerId || "Atacante");
	const target = String(msg?.targetName || (msg?.target === "leader" ? "Líder" : "Aliado"));
	const damage = Number(msg?.damage || 0);
	const hit = !!msg?.hit;
	if (hit) {
		logText(`⚔️ ${owner}: ${attacker} atacou ${target} e causou ${damage} de dano.`);
		return;
	}
	logText(`⚔️ ${owner}: ${attacker} atacou ${target}, mas errou.`);
}

function diaryEffect(msg: any): void {
	const owner = ownerLabel(String(msg?.slot || ""));
	const cardId = String(msg?.cardId || "carta");
	const rawText = String(msg?.text || "").trim();
	if (rawText) {
		const prefix = `${cardId}:`;
		const cleanText = rawText.startsWith(prefix) ? rawText.slice(prefix.length).trim() : rawText;
		logText(`🧩 ${owner}: ${cleanText}`);
		return;
	}
	logText(`🧩 ${owner} ativou ${cardId}.`);
}

function diaryTurnStart(msg: any): void {
	const turnOwner = ownerLabel(String(msg?.turnSlot || ""));
	const add = Number(msg?.add || 0);
	const gainText = add > 0 ? ` e recebeu ${add} fragmento${add === 1 ? "" : "s"}` : "";
	logText(`🔄 Turno de ${turnOwner}${gainText}.`);
}

function normalizeCardId(value: string): string {
	return String(value || "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "")
		.trim();
}

function basenameNoExt(value: string): string {
	const normalized = String(value || "").replace(/\\/g, "/");
	const file = normalized.split("/").pop() || "";
	return file.replace(/\.[a-z0-9]+$/i, "");
}

function basenameCardKey(value: string): string {
	return basenameNoExt(basenameNoExt(value));
}

function pathNoAssetsPrefix(value: string): string {
	return String(value || "")
		.replace(/\\/g, "/")
		.replace(/^\/+/, "")
		.replace(/^assets\//i, "")
		.replace(/^public\//i, "");
}

function resolveCard(cardId: string): CardDef | undefined {
	const raw = String(cardId || "");
	const direct = cardLookup.get(normalizeCardId(raw));
	if (direct) return direct;
	const clean = pathNoAssetsPrefix(raw);
	const byClean = cardLookup.get(normalizeCardId(clean));
	if (byClean) return byClean;
	const byBase = cardLookup.get(normalizeCardId(basenameNoExt(clean)));
	if (byBase) return byBase;
	const byStem = cardLookup.get(normalizeCardId(basenameCardKey(clean)));
	if (byStem) return byStem;
	const expected = normalizeCardId(raw);
	const expectedClean = normalizeCardId(clean);
	const expectedBase = normalizeCardId(basenameNoExt(clean));
	const expectedStem = normalizeCardId(basenameCardKey(clean));
	for (const card of cardDefs) {
		const nameNorm = normalizeCardId(String(card?.name || ""));
		const keyNorm = normalizeCardId(String(card?.key || ""));
		const imgNorm = normalizeCardId(String(card?.img || ""));
		const imgCleanNorm = normalizeCardId(pathNoAssetsPrefix(String(card?.img || "")));
		const imgBaseNorm = normalizeCardId(basenameNoExt(String(card?.img || "")));
		const imgStemNorm = normalizeCardId(basenameCardKey(String(card?.img || "")));
		if (!expected) continue;
		if (expectedStem && [nameNorm, keyNorm, imgNorm, imgCleanNorm, imgBaseNorm, imgStemNorm].includes(expectedStem)) {
			return card;
		}
		const candidates = [nameNorm, keyNorm, imgNorm, imgCleanNorm, imgBaseNorm].filter(Boolean);
		if (candidates.some((value) => value.includes(expected) || expected.includes(value) || value.includes(expectedClean) || expectedClean.includes(value) || value.includes(expectedBase) || expectedBase.includes(value))) {
			return card;
		}
	}
	return undefined;
}

function normalizeKind(value: string | undefined): string {
	return String(value || "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.trim();
}

function getCardKind(cardId: string): string {
	const card = resolveCard(cardId);
	const raw = card?.kind || card?.tipo || "";
	const normalized = normalizeKind(raw);
	if (normalized === "ally" || normalized === "aliado") return "ally";
	if (normalized === "equip" || normalized === "equipamento") return "equip";
	if (normalized === "spell" || normalized === "magia") return "spell";
	if (normalized === "truque" || normalized === "trick") return "truque";
	if (normalized === "env" || normalized === "ambiente") return "env";
	return normalized || "spell";
}

function laneForCard(cardId: string): "field" | "support" | "env" {
	const kind = getCardKind(cardId);
	if (kind === "env") return "env";
	return kind === "ally" ? "field" : "support";
}

function appendCostBadge(container: HTMLElement, cost: number | undefined): void {
	if (!Number.isFinite(cost)) return;
	const badge = document.createElement("div");
	badge.className = "costTag";
	const value = document.createElement("span");
	value.textContent = String(cost);
	badge.appendChild(value);
	container.appendChild(badge);
}

function isNegativeChoiceOption(option: any): boolean {
	const id = normalizeKind(String(option?.id || ""));
	const label = normalizeKind(String(option?.label || ""));
	return id.includes("-no")
		|| id.includes("skip")
		|| id.includes("cancel")
		|| id.includes("fechar")
		|| label.startsWith("nao ")
		|| label === "nao ativar"
		|| label === "cancelar"
		|| label === "fechar";
}

function getChoiceSourceCardId(payload: any): string {
	const explicit = String(payload?.sourceCardId || "").trim();
	if (explicit) return explicit;
	const options = Array.isArray(payload?.options) ? payload.options : [];
	for (const option of options) {
		const candidate = String(option?.cardId || option?.label || "").trim();
		if (candidate && resolveCard(candidate)) return candidate;
	}
	const titleLead = String(payload?.title || "").split(":")[0]?.trim();
	if (titleLead && resolveCard(titleLead)) return titleLead;
	return "";
}

function getChoiceOptionVisual(option: any, payload: any): { cardId: string; muted: boolean } {
	const explicit = String(option?.cardId || "").trim();
	if (explicit) return { cardId: explicit, muted: false };
	const labelCandidate = String(option?.label || "").trim();
	if (labelCandidate && resolveCard(labelCandidate)) {
		return { cardId: labelCandidate, muted: false };
	}
	const sourceCardId = getChoiceSourceCardId(payload);
	return { cardId: sourceCardId, muted: !!sourceCardId && isNegativeChoiceOption(option) };
}

function cardSubclassLine(card: CardDef | undefined): string {
	const parts = [String(card?.classe || "").trim(), String(card?.tipo || "").trim()].filter(Boolean);
	return parts.join(" • ");
}

function getSupportArrayForSide(side: BattleSide): string[] {
	return side === "you" ? currentMySupport : currentEnemySupport;
}

function getSupportAttachArrayForSide(side: BattleSide): number[] {
	return side === "you" ? currentMySupportAttach : currentEnemySupportAttach;
}

function getFieldAtkTempForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMyFieldAtkTemp : currentEnemyFieldAtkTemp;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) ? value : 0;
}

function getFieldAtkPermForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMyFieldAtkPerm : currentEnemyFieldAtkPerm;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) ? value : 0;
}

function getFieldAcPermForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMyFieldAcPerm : currentEnemyFieldAcPerm;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) ? value : 0;
}

function getFieldBlessingForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMyFieldBlessing : currentEnemyFieldBlessing;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) && value > 0 ? value : 0;
}

function getLeaderBlessingForSide(side: BattleSide): number {
	return side === "you" ? currentMyLeaderBlessing : currentEnemyLeaderBlessing;
}

function getAttachedSupportNumericBonusForSide(side: BattleSide, targetPos: number | null, prop: string): number {
	const supports = getSupportArrayForSide(side);
	const attach = getSupportAttachArrayForSide(side);
	const expectedTarget = targetPos == null ? -1 : targetPos;
	let total = 0;
	for (let index = 0; index < supports.length; index += 1) {
		const supportCardId = String(supports[index] || "").trim();
		if (!supportCardId) continue;
		if (Number(attach[index] ?? -2) !== expectedTarget) continue;
		const supportDef = resolveCard(supportCardId) as any;
		const value = Number(supportDef?.[prop] || 0);
		if (Number.isFinite(value)) total += value;
	}
	return total;
}

function getAttachedSupportCounterForSide(side: BattleSide, targetPos: number | null, effect: string): number {
	const supports = getSupportArrayForSide(side);
	const attach = getSupportAttachArrayForSide(side);
	const counters = side === "you" ? currentMySupportCounters : currentEnemySupportCounters;
	const expectedTarget = targetPos == null ? -1 : targetPos;
	let total = 0;
	for (let index = 0; index < supports.length; index += 1) {
		const supportCardId = String(supports[index] || "").trim();
		if (!supportCardId || Number(attach[index] ?? -2) !== expectedTarget) continue;
		if (String(resolveCard(supportCardId)?.effect || "") !== effect) continue;
		const value = Number(counters[index] || 0);
		if (Number.isFinite(value) && value > 0) total += value;
	}
	return total;
}

function cardMatchesAuraTarget(cardId: string, auraTarget: any): boolean {
	if (!auraTarget) return false;
	const def = resolveCard(cardId) as any;
	if (!def) return false;
	if (auraTarget.classe) return normalizeKind(String(def?.classe || "")) === normalizeKind(String(auraTarget.classe || ""));
	if (auraTarget.tipo) return normalizeKind(String(def?.tipo || "")) === normalizeKind(String(auraTarget.tipo || ""));
	if (auraTarget.nameIncludes) return normalizeKind(String(def?.name || cardId || "")).includes(normalizeKind(String(auraTarget.nameIncludes || "")));
	return false;
}

function getAuraAttackBonusForSide(side: BattleSide, cardId: string): number {
	let total = 0;
	const field = side === "you" ? currentMyField : currentEnemyField;
	for (const sourceCardId of field) {
		const sourceDef = resolveCard(sourceCardId) as any;
		if (!sourceCardId || normalizeKind(String(sourceDef?.auraProp || "")) !== "atk") continue;
		if (!cardMatchesAuraTarget(cardId, sourceDef?.auraTarget)) continue;
		const value = Number(sourceDef?.effectValue ?? 1);
		total += Number.isFinite(value) ? value : 1;
	}
	return total;
}

function getAuraHpBonusForSide(side: BattleSide, cardId: string): number {
	let total = 0;
	const field = side === "you" ? currentMyField : currentEnemyField;
	for (const sourceCardId of field) {
		const sourceDef = resolveCard(sourceCardId) as any;
		if (!sourceCardId || String(sourceDef?.effect || "") !== "aura_hp") continue;
		if (!cardMatchesAuraTarget(cardId, sourceDef?.auraTarget)) continue;
		const value = Number(sourceDef?.effectValue ?? 1);
		total += Number.isFinite(value) ? value : 1;
	}
	return total;
}

function countOtherMarcialCardsInBattle(excludedSide?: BattleSide, excludedIndex?: number): number {
	let total = 0;
	for (const cardId of [currentMyLeader, currentEnemyLeader]) if (cardId && cardHasFiliation(cardId, "Marcial")) total += 1;
	for (const [side, source] of [["you", currentMyField], ["ai", currentEnemyField]] as Array<[BattleSide, string[]]>) {
		for (let index = 0; index < source.length; index += 1) {
			const cardId = source[index];
			if (side === excludedSide && index === excludedIndex) continue;
			if (cardId && cardHasFiliation(cardId, "Marcial")) total += 1;
		}
	}
	for (const source of [currentMySupport, currentEnemySupport]) {
		for (const cardId of source) if (cardId && cardHasFiliation(cardId, "Marcial")) total += 1;
	}
	for (const envId of [currentMyEnv, currentEnemyEnv]) if (envId && cardHasFiliation(envId, "Marcial")) total += 1;
	return total;
}

function isYohanCard(cardId: string): boolean {
	const card = resolveCard(cardId);
	const name = normalizeCardId(String(card?.name || cardId || ""));
	return name === normalizeCardId("Yohan, Ronin Vigilante")
		|| name === normalizeCardId("Yoran, Ronin Vigilante")
		|| cardEffectIds(cardId).includes("kornex_buff_per_marcial_in_play");
}

function getMarcialBattleBonus(cardId: string, side?: BattleSide, index?: number): number {
	if (!isYohanCard(cardId)) return 0;
	return Math.max(0, countOtherMarcialCardsInBattle(side, index));
}

function isMarcialBonusEnvCard(cardId: string | null | undefined): boolean {
	const card = resolveCard(String(cardId || ""));
	if (String(card?.effect || "") === "marcial_bonus") return true;
	const normalized = normalizeCardId(String(card?.name || cardId || ""));
	return normalized === "camposensanguentados" || normalized === "campoensanguentado" || normalized === "camposbg";
}

function isMarcialCharacter(cardId: string): boolean {
	const card = resolveCard(cardId);
	const source = normalizeKind(String(card?.filiacao || ""));
	return source.includes(normalizeKind("Marcial"));
}

function hasMarcialEnvAttackBonusForSide(side: BattleSide, attackerId: string): boolean {
	if (!isMarcialBonusEnvCard(currentMyEnv) && !isMarcialBonusEnvCard(currentEnemyEnv)) return false;
	const leaderId = side === "you" ? currentMyLeader : currentEnemyLeader;
	return cardHasFiliation(leaderId, "Marcial") && isMarcialCharacter(attackerId);
}

function getCurrentLeaderHp(side: BattleSide): number {
	const value = side === "you" ? currentMyLeaderHp : currentEnemyLeaderHp;
	if (Number.isFinite(value) && value > 0) return value;
	const leaderId = side === "you" ? currentMyLeader : currentEnemyLeader;
	return Math.max(0, Number(resolveCard(leaderId)?.hp || 0));
}

function getLeaderAttackValue(side: BattleSide, cardId: string): number {
	let total = Number(resolveCard(cardId)?.atkBonus || 0);
	total += getAttachedSupportNumericBonusForSide(side, null, "atkBonus");
	total += getAttachedSupportNumericBonusForSide(side, null, "dmgBonus");
	total += getAttachedSupportCounterForSide(side, null, "draw_bonus");
	if (hasMarcialEnvAttackBonusForSide(side, cardId)) total += 1;
	return Math.max(0, total);
}

function buildChoiceAttackerSummary(payload: any): string {
	const attackerId = String(payload?.attackerId || "").trim();
	const attackerName = String(payload?.attackerName || attackerId || "").trim();
	const currentAttack = Number(payload?.attackerAttack);
	if (!attackerName && !Number.isFinite(currentAttack)) return "";
	const lines: string[] = [];
	if (attackerName) lines.push(`Atacante: ${attackerName}`);
	if (Number.isFinite(currentAttack)) lines.push(`Ataque atual: ${currentAttack}`);
	const targetName = String(payload?.targetName || "").trim();
	if (targetName) lines.push(`Alvo atual: ${targetName}`);
	return lines.join("\n");
}

function getLeaderResistanceValue(side: BattleSide): number {
	return Math.max(0, getAttachedSupportNumericBonusForSide(side, null, "acBonus"));
}

function getLeaderEquipResistanceBonus(side: BattleSide): number {
	const equips = attachedEquipCards(side, null);
	let total = 0;
	for (const equipId of equips) {
		const equip = resolveCard(equipId) as any;
		const value = Number(equip?.acBonus || 0);
		if (Number.isFinite(value)) total += value;
	}
	return Math.max(0, total);
}

function getLeaderMaxHpValue(side: BattleSide, cardId: string): number {
	const baseHp = Number(resolveCard(cardId)?.hp || 20);
	return Math.max(1, baseHp + getAttachedSupportNumericBonusForSide(side, null, "hpBonus") + getLeaderBlessingForSide(side));
}

function getFieldAttackValue(side: BattleSide, index: number, cardId: string): number {
	let total = Number(resolveCard(cardId)?.atkBonus || 0);
	total += getFieldAtkTempForSide(side, index);
	total += getFieldAtkPermForSide(side, index);
	total += getAttachedSupportNumericBonusForSide(side, index, "atkBonus");
	total += getAttachedSupportNumericBonusForSide(side, index, "dmgBonus");
	total += getAttachedSupportCounterForSide(side, index, "draw_bonus");
	total += getFieldVitalMarksForSide(side, index);
	total += getAuraAttackBonusForSide(side, cardId);
	total += getMarcialBattleBonus(cardId, side, index);
	if (hasMarcialEnvAttackBonusForSide(side, cardId)) total += 1;
	return Math.max(0, total);
}

function getFieldResistanceValue(side: BattleSide, index: number, cardId: string): number {
	const baseAc = Number(resolveCard(cardId)?.ac ?? 0);
	return Math.max(0, baseAc + getFieldAcPermForSide(side, index) + getAttachedSupportNumericBonusForSide(side, index, "acBonus"));
}

function getBaseAllyInspectorStats(card: CardDef | undefined): Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> {
	const baseHp = Number(card?.hp || 1);
	const baseAttack = Number(card?.atkBonus || card?.damage || 0);
	const baseResistance = Number(card?.ac || 0);
	return [
		{ label: "Ataque", value: String(baseAttack) },
		{ label: "Resistência", value: String(baseResistance) },
		{ label: "Vida", value: String(baseHp) }
	];
}

function formatStatWithDelta(total: number, base: number): string {
	const diff = total - base;
	if (diff === 0) return String(total);
	return `${total} (${diff > 0 ? "+" : ""}${diff})`;
}

function getFallbackFieldInspectorStats(view: InspectorView, card: CardDef | undefined): Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> {
	const hpValues = view.side === "you" ? currentMyFieldHp : currentEnemyFieldHp;
	const currentHp = Math.max(0, Number(hpValues[view.index || 0] ?? card?.hp ?? 1));
	const baseHp = Number(card?.hp || 1);
	const baseAttack = Number(card?.atkBonus || 0);
	const baseResistance = Number(card?.ac || 0);
	const marcialBonus = getMarcialBattleBonus(view.cardId, view.side as BattleSide, view.index || 0);
	const attackValue = baseAttack + marcialBonus;
	const out: Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> = [
		{ label: "Ataque", value: formatStatWithDelta(attackValue, baseAttack), tone: attackValue > baseAttack ? "good" : "neutral" },
		{ label: "Resistência", value: String(baseResistance) },
		{ label: "Vida", value: `${currentHp}/${baseHp}` }
	];
	if (marcialBonus > 0) out.push({ label: "Bônus Marcial", value: `+${marcialBonus}`, tone: "gold" });
	return out;
}

function getYohanInspectorStats(view: InspectorView, card: CardDef): Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> {
	const index = typeof view.index === "number" ? view.index : 0;
	const hpValues = view.side === "you" ? currentMyFieldHp : currentEnemyFieldHp;
	const currentHp = Math.max(0, Number(hpValues[index] ?? card.hp ?? 1));
	const baseHp = Number(card.hp || 1);
	const baseAttack = Number(card.atkBonus || 0);
	const baseResistance = Number(card.ac || 0);
	const attack = getFieldAttackValue(view.side as BattleSide, index, view.cardId);
	const resistance = getFieldResistanceValue(view.side as BattleSide, index, view.cardId);
	const marcialBonus = getMarcialBattleBonus(view.cardId, view.side as BattleSide, index);
	const out: Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> = [
		{ label: "Ataque", value: formatStatWithDelta(attack, baseAttack), tone: attack > baseAttack ? "good" : "neutral" },
		{ label: "Resistência", value: formatStatWithDelta(resistance, baseResistance), tone: resistance > baseResistance ? "good" : "neutral" },
		{ label: "Vida", value: `${currentHp}/${baseHp}` }
	];
	if (marcialBonus > 0) out.push({ label: "Bônus Marcial", value: `+${marcialBonus}`, tone: "gold" });
	return out;
}

function getInspectorStats(view: InspectorView | null): Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> {
	if (!view?.cardId) return [];
	const card = resolveCard(view.cardId);
	if (!card) return [];
	if (view.lane === "leader" && view.side) {
		const baseHp = Number(card.hp || 20);
		const currentHp = Math.max(0, getCurrentLeaderHp(view.side));
		const maxHp = getLeaderMaxHpValue(view.side, view.cardId);
		const resistance = getLeaderResistanceValue(view.side);
		return [
			{ label: "Vida", value: `${currentHp}/${maxHp}`, tone: currentHp < maxHp ? (currentHp / Math.max(1, maxHp) <= 0.5 ? "bad" : "neutral") : (maxHp > baseHp ? "gold" : "neutral") },
			{ label: "Resistência", value: String(resistance), tone: resistance > 0 ? "good" : "neutral" }
		];
	}
	if (view.lane === "field" && view.side && typeof view.index === "number") {
		if (card && isYohanCard(view.cardId)) return getYohanInspectorStats(view, card);
		const hpValues = view.side === "you" ? currentMyFieldHp : currentEnemyFieldHp;
		const currentHp = Math.max(0, Number(hpValues[view.index] ?? 0));
		const maxHp = getDisplayedFieldMaxHp(view.side, view.index, view.cardId);
		const attack = getFieldAttackValue(view.side, view.index, view.cardId);
		const resistance = getFieldResistanceValue(view.side, view.index, view.cardId);
		const baseAttack = Number(card.atkBonus || 0);
		const baseResistance = Number(card.ac || 0);
		const baseHp = Number(card.hp || 1);
		const marcialBonus = getMarcialBattleBonus(view.cardId, view.side, view.index);
		const hpValue = maxHp === baseHp ? `${currentHp}/${maxHp}` : `${currentHp}/${maxHp} (${maxHp > baseHp ? "+" : ""}${maxHp - baseHp})`;
		const out: Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> = [
			{ label: "Ataque", value: String(attack), tone: attack > baseAttack ? "good" : (attack < baseAttack ? "bad" : "neutral") },
			{ label: "Resistência", value: formatStatWithDelta(resistance, baseResistance), tone: resistance > baseResistance ? "good" : (resistance < baseResistance ? "bad" : "neutral") },
			{ label: "Vida", value: hpValue, tone: currentHp < maxHp ? (currentHp / Math.max(1, maxHp) <= 0.5 ? "bad" : "neutral") : (maxHp > baseHp ? "good" : "neutral") }
		];
		if (marcialBonus > 0) out.push({ label: "Bônus Marcial", value: `+${marcialBonus}`, tone: "gold" });
		return out;
	}
	if (view.lane === "support") {
		return [
			Number((card as any)?.atkBonus || 0) ? { label: "Ataque", value: `+${Number((card as any)?.atkBonus || 0)}`, tone: "good" } : null,
			Number((card as any)?.acBonus || 0) ? { label: "Resistência", value: `+${Number((card as any)?.acBonus || 0)}`, tone: "good" } : null,
			Number((card as any)?.hpBonus || 0) ? { label: "Vida", value: `+${Number((card as any)?.hpBonus || 0)}`, tone: "good" } : null,
			Number((card as any)?.dmgBonus || 0) ? { label: "Dano", value: `+${Number((card as any)?.dmgBonus || 0)}`, tone: "gold" } : null
		].filter(Boolean) as Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }>;
	}
	if (getCardKind(view.cardId) === "ally") {
		return getBaseAllyInspectorStats(card);
	}
	if (getCardKind(view.cardId) === "chosen") {
		const baseHp = Number(card.hp || 20);
		return [{ label: "Vida", value: String(baseHp), tone: "gold" }];
	}
	return [];
}

function getInspectorStatsSafe(view: InspectorView | null): Array<{ label: string; value: string; tone?: "good" | "bad" | "neutral" | "gold" }> {
	try {
		return getInspectorStats(view);
	} catch {
		const card = resolveCard(view?.cardId || "");
		if (view?.lane === "field" && view.side && typeof view.index === "number") return getFallbackFieldInspectorStats(view, card);
		if (getCardKind(view?.cardId || "") === "ally") return getBaseAllyInspectorStats(card);
		return [];
	}
}

function canSelectCombatTarget(target: BattleTarget): boolean {
	if (!isMyTurn || currentPhase !== "COMBAT" || selectedAttackerPos === null) return false;
	const runtime = getBattleRuntime();
	return canAttackTargetQuiet(runtime, { side: "you", idx: selectedAttackerPos }, target);
}

function cardPreviewDetails(cardId: string, card: CardDef | undefined, includeCost = true, includeFiliation = true, view: InspectorView | null = null): string {
	const headline = [
		card?.name || cardId,
		includeCost && typeof card?.cost === "number" ? `Custo ${card.cost}` : "",
		includeFiliation && card?.filiacao ? `Filiação ${card.filiacao}` : ""
	].filter(Boolean).join(" • ");
	const subclass = cardSubclassLine(card);
	const text = String(card?.text || "").trim();
	return [headline, subclass, text].filter(Boolean).join("\n");
}

function previewFiliationLine(card: CardDef | undefined): string {
	const parts = [String(card?.filiacao || "").trim(), typeof card?.cost === "number" ? `Custo ${card.cost}` : ""].filter(Boolean);
	return parts.join(" • ");
}

function previewTextLine(cardId: string, card: CardDef | undefined): string {
	const text = String(card?.text || "").trim();
	return text || String(card?.description || "").trim() || String(card?.tipo || cardId || "").trim();
}

function buildMobileInspectCard(target: string | InspectorView | null): MobileInspectCard | null {
	const nextView = normalizedInspectorView(typeof target === "string" ? { cardId: target } : target);
	if (!nextView?.cardId) return null;
	const card = resolveCard(nextView.cardId);
	return {
		cardId: nextView.cardId,
		title: String(card?.name || nextView.cardId || "Carta"),
		imageSrc: asThumbnailAssetPath(card?.img || CARD_BACK_ASSET),
		typeLine: cardSubclassLine(card),
		filiationLine: previewFiliationLine(card),
		text: previewTextLine(nextView.cardId, card),
		formatEffects: card?.escolha1 === true || card?.kind === "leader",
		isChoiceOne: card?.escolha1 === true,
		keywords: Array.isArray(card?.keywords) ? card.keywords : [],
		stats: getInspectorStatsSafe(nextView).map((item) => `${item.label}: ${item.value}`),
	};
}

function bindMobileCardInspect(element: HTMLElement, target: string | InspectorView | null): void {
	const inspectElement = element as HTMLElement & { __mobileInspectTarget?: string | InspectorView | null; __mobileInspectBound?: boolean };
	inspectElement.__mobileInspectTarget = target;
	if (inspectElement.__mobileInspectBound) return;
	inspectElement.__mobileInspectBound = true;
	mobileCardInspect.bind(inspectElement, () => buildMobileInspectCard(inspectElement.__mobileInspectTarget || null));
}

function asAssetPath(path: string | undefined): string {
	if (!path) return "";
	if (/^(https?:|data:|file:|\/\/)/i.test(path)) return path;
	const appendVersion = (value: string) => {
		if (/^\/(?:allies|spell|equip|envs|chosens|fragments|trick|coleções)\/.+\.(?:png|jpe?g|webp|avif)(?:[?#].*)?$/i.test(value)) {
			value = `/publicadas${value.replace(/\.(?:png|jpe?g|webp|avif)(?=[?#]|$)/i, ".png")}`;
		}
		const [base, hash] = value.split("#", 2);
		const separator = base.includes("?") ? "&" : "?";
		return `${base}${separator}v=${encodeURIComponent(ASSET_CACHE_VERSION)}${hash === undefined ? "" : `#${hash}`}`;
	};
	if (path.startsWith("/")) return appendVersion(path);
	let normalized = String(path).replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\.\.\//, "");
	if (normalized.startsWith("assets/")) normalized = normalized.slice("assets/".length);
	return appendVersion(`/${normalized}`);
}

function asThumbnailAssetPath(path: string): string {
	if (/^(https?:|data:|file:|\/\/)/i.test(path) || path.includes(".thumb.")) return asAssetPath(path);
	const cleanPath = String(path).split(/[?#]/, 1)[0];
	const normalized = cleanPath
		.replace(/\\/g, "/")
		.replace(/^\.\//, "")
		.replace(/^\.\.\//, "")
		.replace(/^\//, "")
		.replace(/^assets\//, "");
	const thumbnailPath = normalized.replace(/\.(png|jpe?g|webp|avif)$/i, ".thumb.webp");
	if (thumbnailPath === normalized) return asAssetPath(path);
	return asAssetPath(`/publicadas/${thumbnailPath}`);
}

function setThumbnailSource(image: HTMLImageElement, path: string): void {
	image.dataset.cardArtwork = String(!/^(https?:|data:|file:|\/\/)/i.test(path)
		&& /(?:^|\/)(?:allies|spell|equip|envs|chosens|fragments|trick|coleções)\//i.test(path));
	const originalSource = asAssetPath(path);
	const thumbnailSource = asThumbnailAssetPath(path);
	const currentSource = image.getAttribute("src");
	if (currentSource === thumbnailSource || currentSource === originalSource) return;
	image.onerror = thumbnailSource === originalSource
		? null
		: () => {
			image.onerror = null;
			image.src = originalSource;
		};
	image.src = thumbnailSource;
}

function cardKeywords(cardId: string): string[] {
	const card = resolveCard(cardId);
	const text = String(card?.text || "").toLowerCase();
	const keywords: string[] = [];
	const rawKeywords = Array.isArray((card as any)?.keywords) ? ((card as any).keywords as unknown[]).map((kw) => String(kw || "").toLowerCase()) : [];
	if (rawKeywords.includes("investida") || text.includes("investida")) keywords.push("investida");
	if (rawKeywords.includes("provocar") || text.includes("provocar") || text.includes("desafio")) keywords.push("provocar");
	if (rawKeywords.includes("bloquear") || text.includes("bloquear") || text.includes("interpor")) keywords.push("bloquear");
	if (rawKeywords.includes("atropelar") || text.includes("atropelar")) keywords.push("atropelar");
	return keywords;
}

function cardEffectIds(cardId: string): string[] {
	const card = resolveCard(cardId);
	const raw = [card?.effect, (card as any)?.effectA, (card as any)?.effectB];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const value of raw) {
		if (typeof value !== "string") continue;
		const effectId = String(value || "").trim();
		if (!effectId || seen.has(effectId)) continue;
		seen.add(effectId);
		out.push(effectId);
	}
	return out;
}

function leaderHasEffect(cardId: string, effectId: string): boolean {
	return cardEffectIds(cardId).includes(String(effectId || "").trim());
}

function hasManualLeaderPower(cardId: string): boolean {
	return leaderHasEffect(cardId, "valbrak_citizen_boost")
		|| leaderHasEffect(cardId, "ademais_spider_burst")
		|| leaderHasEffect(cardId, "leafae_vital_guard");
}

function canUseLeaderPower(): boolean {
	if (!room || !isMyTurn || currentPhase !== "PREP" || currentMyLeaderTapped) return false;
	if (leaderHasEffect(currentMyLeader, "valbrak_citizen_boost")) return currentMyFragments >= 2;
	if (leaderHasEffect(currentMyLeader, "ademais_spider_burst")) return currentMyLeaderSpiderMarks >= 4;
	if (leaderHasEffect(currentMyLeader, "leafae_vital_guard")) return currentMyLeaderVitalMarks >= 3;
	return false;
}

function toBattleCard(cardId: string, side: BattleSide, index: number): BattleCard | null {
	const cleanId = String(cardId || "").trim();
	if (!cleanId) return null;
	const card = resolveCard(cleanId);
	return {
		name: card?.name || cleanId,
		hp: 1,
		ac: 1,
		tapped: tappedBySide[side].has(index),
		summonedThisTurn: summonedBySide[side].has(index),
		classe: card?.classe,
		cost: Number(card?.cost || 0),
		keywords: cardKeywords(cleanId),
		atkBonus: 0,
		atkBonusTemp: 0,
		damage: 1,
		damageBonusTemp: 0
	};
}

function getBattleRuntime(): BattleRuntime {
	const youLeaderDef = resolveCard(currentMyLeader);
	const aiLeaderDef = resolveCard(currentEnemyLeader);
	return {
		state: {
			phase: currentBattlePhase(),
			turnCount: { you: myTurnCount, ai: enemyTurnCount },
			you: {
				leader: currentMyLeader ? { name: youLeaderDef?.name || currentMyLeader, hp: Number(youLeaderDef?.hp || 20), tapped: currentMyLeaderTapped } : null,
				allies: currentMyField.map((cardId, index) => toBattleCard(cardId, "you", index)),
				grave: []
			},
			ai: {
				leader: currentEnemyLeader ? { name: aiLeaderDef?.name || currentEnemyLeader, hp: Number(aiLeaderDef?.hp || 20), tapped: currentEnemyLeaderTapped } : null,
				allies: currentEnemyField.map((cardId, index) => toBattleCard(cardId, "ai", index)),
				grave: []
			}
		},
		rnd: (sides) => Math.floor(Math.random() * Math.max(1, sides)),
		hasKw: (card, keyword) => {
			const expected = normalizeKind(keyword);
			return (card.keywords || []).some((kw) => normalizeKind(kw) === expected);
		},
		leaderIs: (side, idOrName) => {
			const leaderId = side === "you" ? currentMyLeader : currentEnemyLeader;
			const leaderDef = resolveCard(leaderId);
			const probe = normalizeCardId(idOrName);
			return normalizeCardId(leaderId) === probe
				|| normalizeCardId(leaderDef?.name || "") === probe
				|| normalizeCardId(leaderDef?.key || "") === probe
				|| cardEffectIds(leaderId).some((effectId) => normalizeCardId(effectId) === probe);
		},
		getAC: () => 1,
		log,
		logEffect: (message) => log("EFFECT", { text: message }),
		logAttackResult: (hit, message) => log(hit ? "HIT" : "MISS", { text: message }),
		render: () => {
			if (view.selectedAttackerEl) {
				if (selectedAttackerPos === null) view.selectedAttackerEl.textContent = "—";
				else view.selectedAttackerEl.textContent = `[${selectedAttackerPos}] ${currentMyField[selectedAttackerPos] || "—"}`;
			}
		},
		onAttackResolved: (selection: AttackSelection, target: BattleTarget) => {
			if (!room) return;
			if (selection.side !== "you") return;
			if (selection.leader) return;
			stopAttackArrow();
			resetBoardAttackSelection();
			if (target.type === "ally") {
				selectedTargetType = "ally";
				selectedTargetPos = target.index;
				room.send("attack", { attackerPos: selection.idx, target: "ally", targetPos: target.index });
				return;
			}
			selectedTargetType = "leader";
			selectedTargetPos = null;
			room.send("attack", { attackerPos: selection.idx, target: "leader" });
		},
		serverAuthoritative: true
	};
}

function getAttackConfirmEls() {
	return {
		modal: document.getElementById("attackConfirmModal") as HTMLElement | null,
		title: document.getElementById("attackConfirmTitle"),
		text: document.getElementById("attackConfirmText"),
		btnYes: document.getElementById("btnAttackConfirmYes") as HTMLButtonElement | null,
		btnNo: document.getElementById("btnAttackConfirmNo") as HTMLButtonElement | null
	};
}

function hideAttackConfirmModal(): void {
	pendingAttackConfirmPos = null;
	const { modal } = getAttackConfirmEls();
	if (modal) modal.style.display = "none";
}

function showAttackConfirmModal(index: number): void {
	pendingAttackConfirmPos = index;
	const cardId = currentMyField[index] || "esta carta";
	const card = resolveCard(cardId);
	const { modal, title, text } = getAttackConfirmEls();
	if (title) title.textContent = `Atacar com ${card?.name || cardId}?`;
	if (text) text.textContent = "Confirme para escolher o alvo do ataque. Se cancelar, a fase de combate continua sem alterar a seleção.";
	if (modal) modal.style.display = "flex";
}

function confirmPendingBoardAttack(): void {
	const index = pendingAttackConfirmPos;
	hideAttackConfirmModal();
	if (index === null) return;
	commitBoardAttackFrom(index);
}

function beginBoardAttackFrom(index: number): void {
	if (!isMyTurn || currentPhase !== "COMBAT") return;
	if (selectedAttackerPos === index) {
		resetBoardAttackSelection();
		cancelBoardAttackSelection();
		return;
	}
	const runtime = getBattleRuntime();
	const card = runtime.state.you.allies[index] ?? null;
	if (!canAttackCardQuiet(runtime, "you", card)) {
		resetBoardAttackSelection();
		cancelBoardAttackSelection();
		return;
	}
	showAttackConfirmModal(index);
}

function commitBoardAttackFrom(index: number): void {
	if (!isMyTurn || currentPhase !== "COMBAT") return;
	const runtime = getBattleRuntime();
	const card = runtime.state.you.allies[index] ?? null;
	if (!canAttackCardQuiet(runtime, "you", card)) {
		resetBoardAttackSelection();
		cancelBoardAttackSelection();
		return;
	}
	selectedAttackerPos = index;
	selectedTargetType = "leader";
	selectedTargetPos = null;
	startAttackArrow(document.getElementById(`you-ally-${index}`));
	if (view.selectedAttackerEl) view.selectedAttackerEl.textContent = `[${index}] ${currentMyField[index] || "—"}`;
	if (view.selectedTargetEl) view.selectedTargetEl.textContent = "Líder inimigo";
	rerenderCombatSelectionState();
	selectAttacker(runtime, "you", index);
	if (!document.querySelector(".slot.combat-target")) {
		resetBoardAttackSelection();
		cancelBoardAttackSelection();
	}
}

function canSelectCombatAttacker(index: number): boolean {
	if (!isMyTurn || currentPhase !== "COMBAT") return false;
	if (selectedAttackerPos === index) return true;
	const runtime = getBattleRuntime();
	const card = runtime.state.you.allies[index] ?? null;
	return canAttackCardQuiet(runtime, "you", card);
}

function rerenderCombatSelectionState(): void {
	renderMyField(currentMyField, currentMyFieldHp);
	renderEnemyField(currentEnemyField, currentEnemyFieldHp);
	renderLeaderSlot("you-leader", currentMyLeader, currentMyLeaderHp);
	renderLeaderSlot("ai-leader", currentEnemyLeader, currentEnemyLeaderHp);
	syncEnemyLeaderCombatTargetState();
}

function syncEnemyLeaderCombatTargetState(): void {
	const enemyLeaderSlot = document.getElementById("ai-leader");
	if (!enemyLeaderSlot) return;
	enemyLeaderSlot.classList.toggle("combat-target", canSelectCombatTarget({ type: "leader", side: "ai" }));
	clearAttackTargetHover(enemyLeaderSlot as HTMLElement);
	enemyLeaderSlot.onclick = () => {
		if (!canSelectCombatTarget({ type: "leader", side: "ai" })) return;
		resolveSelectedBoardAttack({ type: "leader", side: "ai" });
	};
	if (canSelectCombatTarget({ type: "leader", side: "ai" })) {
		(enemyLeaderSlot as HTMLElement & { __attackHoverCleanup?: (() => void) | null }).__attackHoverCleanup = bindAttackTargetHover(enemyLeaderSlot);
	}
}

function cancelBoardAttackSelection(): void {
	stopAttackArrow();
	endAttackCleanup(getBattleRuntime());
}

function resetBoardAttackSelection(): void {
	stopAttackArrow();
	selectedAttackerPos = null;
	selectedTargetType = "leader";
	selectedTargetPos = null;
	if (view.selectedAttackerEl) view.selectedAttackerEl.textContent = "—";
	if (view.selectedTargetEl) view.selectedTargetEl.textContent = "Líder inimigo";
	rerenderCombatSelectionState();
}

function resolveSelectedBoardAttack(target: BattleTarget): void {
	const runtime = getBattleRuntime();
	if (selectedAttackerPos !== null) {
		selectAttacker(runtime, "you", selectedAttackerPos);
	}
	resolveAttackOn(runtime, target);
	stopAttackArrow();
	resetBoardAttackSelection();
}

function sameInspectorView(a: InspectorView | null, b: InspectorView | null): boolean {
	return a?.cardId === b?.cardId && a?.side === b?.side && a?.lane === b?.lane && a?.index === b?.index;
}

function normalizedInspectorView(viewState: InspectorView | null): InspectorView | null {
	if (!viewState?.cardId || !String(viewState.cardId).trim()) return null;
	return {
		cardId: String(viewState.cardId).trim(),
		side: viewState.side,
		lane: viewState.lane,
		index: typeof viewState.index === "number" ? viewState.index : undefined
	};
}

function renderInspector(target: string | InspectorView | null): void {
	const img = document.getElementById("bigImg") as HTMLImageElement | null;
	const meta = document.getElementById("bigMeta");
	const stats = document.getElementById("bigStats");
	const titleEl = document.getElementById("bigMetaTitle");
	const filiationEl = document.getElementById("bigMetaFiliation");
	const subclassEl = document.getElementById("bigMetaSubclass");
	const textEl = document.getElementById("bigMetaText");
	if (!img || !meta || !stats || !titleEl || !filiationEl || !subclassEl || !textEl) return;
	const nextView = normalizedInspectorView(typeof target === "string" ? { cardId: target } : target);
	if (!nextView?.cardId) {
		img.src = "";
		img.alt = "Carta selecionada";
		stats.innerHTML = "";
		titleEl.textContent = "Passe o mouse em uma carta";
		filiationEl.textContent = "para ver detalhes.";
		subclassEl.textContent = "";
		textEl.textContent = "";
		return;
	}
	const card = resolveCard(nextView.cardId);
	if (card?.img) setThumbnailSource(img, card.img);
	else img.src = "";
	img.alt = card?.name || nextView.cardId;
	stats.innerHTML = "";
	for (const item of getInspectorStatsSafe(nextView)) {
		const pill = document.createElement("div");
		pill.className = `bigStat${item.tone ? ` bigStat--${item.tone}` : ""}`;
		pill.textContent = `${item.label}: ${item.value}`;
		stats.appendChild(pill);
	}
	titleEl.textContent = String(card?.name || nextView.cardId || "Carta");
	filiationEl.textContent = previewFiliationLine(card);
	subclassEl.textContent = cardSubclassLine(card);
	renderCardRulesText(textEl, previewTextLine(nextView.cardId, card), card?.escolha1 === true || card?.kind === "leader", card?.escolha1 === true, Array.isArray(card?.keywords) ? card.keywords : []);
}

function setInspector(target: string | InspectorView | null): void {
	const nextView = normalizedInspectorView(typeof target === "string" ? { cardId: target } : target);
	selectedInspectorView = nextView;
	selectedHandCardId = nextView?.lane === "hand" ? nextView.cardId : (nextView?.cardId || selectedHandCardId);
	renderInspector(nextView);
}


function setHoveredInspector(target: string | InspectorView | null): void {
	hoveredInspectorView = normalizedInspectorView(typeof target === "string" ? { cardId: target } : target);
	const fallback = hoveredInspectorView || selectedInspectorView || (selectedHandCardId ? { cardId: selectedHandCardId } : null);
	renderInspector(fallback);
}

function isMobileGameplay(): boolean {
	return window.matchMedia("(max-width: 980px)").matches;
}

function syncMobilePreviewState(): void {
	const button = document.getElementById("btnTogglePreview") as HTMLButtonElement | null;
	const fab = document.getElementById("mobilePreviewFab") as HTMLButtonElement | null;
	const isOpen = document.body.classList.contains("mobile-preview-open");
	const isMobile = isMobileGameplay();
	if (isMobile) document.body.classList.remove("mobile-preview-open");
	if (button) {
		button.textContent = isMobile ? "Fechar" : "Minimizar";
		button.setAttribute("aria-expanded", isOpen ? "true" : "false");
	}
	if (fab) {
		fab.hidden = true;
		fab.setAttribute("aria-expanded", isOpen ? "true" : "false");
		fab.classList.toggle("is-active", isOpen);
		fab.setAttribute("aria-label", isOpen ? "Fechar detalhes da carta" : "Ver detalhes da carta");
	}
}

function openMobilePreview(target?: string | InspectorView | null): void {
	const nextTarget = target || (isMobileGameplay()
		? (selectedInspectorView || (selectedHandCardId ? { cardId: selectedHandCardId, side: "you", lane: "hand" } : null) || hoveredInspectorView)
		: (hoveredInspectorView || selectedInspectorView || (selectedHandCardId ? { cardId: selectedHandCardId } : null)));
	if (nextTarget) setInspector(nextTarget);
	if (!isMobileGameplay()) return;
	return;
}

function closeMobilePreview(): void {
	document.body.classList.remove("mobile-preview-open");
	syncMobilePreviewState();
}

function toggleMobilePreview(): void {
	if (!isMobileGameplay()) return;
	if (document.body.classList.contains("mobile-preview-open")) {
		closeMobilePreview();
		return;
	}
	openMobilePreview();
}

function attachMobilePreviewGesture(element: HTMLElement, inspectorTarget?: string | InspectorView | null): void {
	bindMobileCardInspect(element, inspectorTarget || null);
}

function setupMobilePreviewToggle(): void {
	const button = document.getElementById("btnTogglePreview") as HTMLButtonElement | null;
	const fab = document.getElementById("mobilePreviewFab") as HTMLButtonElement | null;
	if (fab) fab.hidden = true;
	if (!button) return;
	let suppressFabClick = false;

	const saveFabPosition = (left: number, top: number) => {
		try {
			localStorage.setItem(MOBILE_PREVIEW_FAB_POSITION_KEY, JSON.stringify({ left, top }));
		} catch {
			// Ignore storage failures.
		}
	};

	const clampFabPosition = (left: number, top: number) => {
		if (!fab) return { left, top };
		const margin = 8;
		const maxLeft = Math.max(margin, window.innerWidth - fab.offsetWidth - margin);
		const maxTop = Math.max(margin, window.innerHeight - fab.offsetHeight - margin);
		return {
			left: Math.min(Math.max(margin, left), maxLeft),
			top: Math.min(Math.max(margin, top), maxTop),
		};
	};

	const applyFabPosition = (left: number, top: number, persist = false) => {
		if (!fab) return;
		const next = clampFabPosition(left, top);
		fab.style.left = `${Math.round(next.left)}px`;
		fab.style.top = `${Math.round(next.top)}px`;
		fab.style.bottom = "auto";
		if (persist) saveFabPosition(next.left, next.top);
	};

	const restoreFabPosition = () => {
		if (!fab) return;
		try {
			const raw = localStorage.getItem(MOBILE_PREVIEW_FAB_POSITION_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw) as { left?: unknown; top?: unknown };
			const left = Number(parsed?.left);
			const top = Number(parsed?.top);
			if (!Number.isFinite(left) || !Number.isFinite(top)) return;
			applyFabPosition(left, top);
		} catch {
			// Ignore invalid persisted position.
		}
	};

	button.onclick = () => {
		if (!isMobileGameplay()) return;
		closeMobilePreview();
	};
	if (fab) {
		fab.onclick = () => {
			if (suppressFabClick) {
				suppressFabClick = false;
				return;
			}
			toggleMobilePreview();
		};

		let pointerId: number | null = null;
		let dragStartX = 0;
		let dragStartY = 0;
		let originLeft = 0;
		let originTop = 0;
		let moved = false;

		fab.addEventListener("pointerdown", (event) => {
			if (!isMobileGameplay()) return;
			pointerId = event.pointerId;
			dragStartX = event.clientX;
			dragStartY = event.clientY;
			const rect = fab.getBoundingClientRect();
			originLeft = rect.left;
			originTop = rect.top;
			moved = false;
			fab.classList.add("is-dragging");
			fab.setPointerCapture?.(event.pointerId);
			event.preventDefault();
		});

		fab.addEventListener("pointermove", (event) => {
			if (pointerId !== event.pointerId) return;
			const deltaX = event.clientX - dragStartX;
			const deltaY = event.clientY - dragStartY;
			if (!moved && Math.hypot(deltaX, deltaY) < 6) return;
			moved = true;
			applyFabPosition(originLeft + deltaX, originTop + deltaY);
			event.preventDefault();
		});

		const finishDrag = (event: PointerEvent) => {
			if (pointerId !== event.pointerId) return;
			fab.classList.remove("is-dragging");
			fab.releasePointerCapture?.(event.pointerId);
			pointerId = null;
			if (!moved) return;
			suppressFabClick = true;
			const rect = fab.getBoundingClientRect();
			applyFabPosition(rect.left, rect.top, true);
			window.setTimeout(() => {
				suppressFabClick = false;
			}, 180);
		};

		fab.addEventListener("pointerup", finishDrag);
		fab.addEventListener("pointercancel", finishDrag);

		restoreFabPosition();
	}

	window.addEventListener("resize", () => {
		if (!isMobileGameplay()) document.body.classList.remove("mobile-preview-open");
		if (fab && fab.style.left && fab.style.top) {
			const rect = fab.getBoundingClientRect();
			applyFabPosition(rect.left, rect.top, true);
		}
		syncMobilePreviewState();
	});

	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape") closeMobilePreview();
	});

	syncMobilePreviewState();
}

function buildHandCard(cardId: string, selected: boolean, onClick?: () => void, inspectorView?: InspectorView | null): HTMLButtonElement {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "card handCard slotCard";
	button.style.cursor = onClick ? "pointer" : "default";
	button.style.padding = "0";
	button.draggable = !!onClick;
	button.dataset.cardId = cardId;
	button.dataset.cardKind = getCardKind(cardId);
	if (selected) button.classList.add("is-selected");

	const card = resolveCard(cardId);
	if (card?.img) {
		const image = document.createElement("img");
		setThumbnailSource(image, card.img);
		image.alt = card.name || cardId;
		image.className = "slotCardImg";
		image.decoding = "async";
		image.loading = "lazy";
		button.appendChild(image);
	} else {
		const fallback = document.createElement("div");
		fallback.className = "slotCardFallback";
		fallback.textContent = cardId;
		button.appendChild(fallback);
	}
	if (inspectorView?.lane === "hand") appendCostBadge(button, card?.cost);
	attachMobilePreviewGesture(button, inspectorView || cardId);

	button.onmouseenter = () => setHoveredInspector(inspectorView || cardId);
	button.onfocus = () => setHoveredInspector(inspectorView || cardId);
	button.onmouseleave = () => setHoveredInspector(null);
	button.onblur = () => setHoveredInspector(null);
	button.ondragstart = (event) => {
		if (fieldChoices.active) {
			event.preventDefault();
			return;
		}
		if (!event.dataTransfer || !isMyTurn || currentPhase !== "PREP") return;
		event.dataTransfer.effectAllowed = "move";
		event.dataTransfer.setData("text/plain", cardId);
		event.dataTransfer.setData("application/x-card-kind", getCardKind(cardId));
	};
	if (onClick) button.onclick = onClick;
	return button;
}

function reconcileChildren(container: HTMLElement, children: HTMLElement[]): void {
	const retained = new Set(children);
	for (const child of Array.from(container.children)) {
		if (!retained.has(child as HTMLElement)) child.remove();
	}
	for (let index = 0; index < children.length; index += 1) {
		if (container.children[index] !== children[index]) {
			container.insertBefore(children[index], container.children[index] || null);
		}
	}
}

function syncBoardCard(slot: HTMLElement, cardId: string, inspectorView: InspectorView): HTMLButtonElement | null {
	let card = slot.querySelector<HTMLButtonElement>(":scope > button.card");
	if (!cardId || card?.dataset.cardId !== cardId) {
		for (const old of Array.from(slot.querySelectorAll(":scope > .card"))) old.remove();
		if (!cardId) return null;
		card = buildHandCard(cardId, false, undefined, inspectorView);
		card.className = "card slotCard";
		card.style.width = "100%";
		card.style.height = "100%";
		card.style.margin = "0";
		slot.appendChild(card);
	}
	const image = card.querySelector<HTMLImageElement>(".slotCardImg");
	const definition = resolveCard(cardId);
	if (image && definition?.img) setThumbnailSource(image, definition.img);
	for (const badge of Array.from(card.querySelectorAll(":scope > .markerTag, :scope > .allyStatsRow, :scope > .equipAttachTag"))) {
		badge.remove();
	}
	return card;
}

let pendingMulliganShowcase = false;
let lastOpponentMulliganSwapped = 0;
const pendingDrawCount: Record<BattleSide, number> = { you: 0, ai: 0 };
const pendingBottomBeforeDraw: Record<BattleSide, boolean> = { you: false, ai: false };

function resolveCardElementFrontSrc(el: HTMLElement): string {
	const img = el.querySelector<HTMLImageElement>(".slotCardImg");
	if (img?.currentSrc) return img.currentSrc;
	if (img?.src) return img.src;
	const def = resolveCard(String(el.dataset.cardId || ""));
	return def?.img ? asThumbnailAssetPath(def.img) : "";
}

function resolveDeckSleeveSrc(side: BattleSide): string {
	const deckSlotId = side === "you" ? "you-deck" : "ai-deck";
	const liveDeckImg = document.querySelector<HTMLImageElement>(`#${deckSlotId} .slotCardImg`);
	if (liveDeckImg && liveDeckImg.complete && liveDeckImg.naturalWidth > 0 && liveDeckImg.currentSrc) {
		return liveDeckImg.currentSrc;
	}
	const raw = cardBackAssetForSide(side);
	if (raw.startsWith("/assets/")) {
		const thumb = raw.replace(/\.(png|jpe?g|webp|avif)$/i, ".thumb.webp");
		return asAssetPath(`/publicadas${thumb}`);
	}
	return asThumbnailAssetPath(raw);
}

function handleDeckLogEvent(name: string, msg: any): void {
	if (name === "MULLIGAN_RESOLVED") {
		const p1Swapped = Math.max(0, Number(msg?.p1Swapped || 0));
		const p2Swapped = Math.max(0, Number(msg?.p2Swapped || 0));
		lastOpponentMulliganSwapped = slot === "p1" ? p2Swapped : p1Swapped;
		if (isSpectator) {
			const youDeck = document.getElementById("you-deck");
			const aiDeck = document.getElementById("ai-deck");
			const youSleeve = resolveDeckSleeveSrc("you");
			const aiSleeve = resolveDeckSleeveSrc("ai");
			if (p1Swapped > 0 && youDeck) {
				const youHandRect = document.getElementById("youHand")?.getBoundingClientRect();
				playPutCardBottomDeckAnimation({
					deckEl: youDeck,
					sleeveSrc: youSleeve,
					source: youHandRect && youHandRect.width > 0 ? "hand" : "top",
					count: Math.min(3, p1Swapped),
					handOrigins: youHandRect && youHandRect.width > 0
						? Array.from({ length: Math.min(3, p1Swapped) }, () => ({
							rect: new DOMRect(youHandRect.left + youHandRect.width / 2 - 28, youHandRect.top, 56, 78),
							imageSrc: youSleeve
						}))
						: undefined
				});
			}
			if (p2Swapped > 0 && aiDeck) {
				const aiHandRect = document.getElementById("aiHand")?.getBoundingClientRect();
				playPutCardBottomDeckAnimation({
					deckEl: aiDeck,
					sleeveSrc: aiSleeve,
					source: aiHandRect && aiHandRect.width > 0 ? "hand" : "top",
					count: Math.min(3, p2Swapped),
					handOrigins: aiHandRect && aiHandRect.width > 0
						? Array.from({ length: Math.min(3, p2Swapped) }, () => ({
							rect: new DOMRect(aiHandRect.left + aiHandRect.width / 2 - 28, aiHandRect.top, 56, 78),
							imageSrc: aiSleeve
						}))
						: undefined
				});
			}
			const shuffleDelay = p1Swapped > 0 || p2Swapped > 0 ? 760 : 80;
			window.setTimeout(() => {
				if (youDeck) playDeckShuffleAnimation(youDeck, youSleeve);
				if (aiDeck) playDeckShuffleAnimation(aiDeck, aiSleeve);
			}, shuffleDelay);
		}
		return;
	}
	if (name !== "DECK_ACTION") return;
	const side = sideFromServerSlot((msg?.slot || "") as "p1" | "p2");
	if (!side) return;
	const deckEl = document.getElementById(side === "you" ? "you-deck" : "ai-deck");
	const sleeveSrc = resolveDeckSleeveSrc(side);
	const kind = String(msg?.kind || "");
	if (kind === "draw") {
		if (currentPhase === "MULLIGAN" || currentPhase === "INITIATIVE" || isMulliganShowcaseRunning()) return;
		pendingDrawCount[side] += Math.max(1, Number(msg?.count || 1));
		return;
	}
	if (kind === "shuffle") {
		playDeckShuffleAnimation(deckEl, sleeveSrc);
		return;
	}
	if (kind === "bottom") {
		const source = msg?.source === "hand" ? "hand" : "top";
		const count = Math.max(1, Number(msg?.count || 1));
		pendingBottomBeforeDraw[side] = true;

		let handOrigins: Array<{ rect: DOMRect; imageSrc?: string }> | undefined;
		if (source === "hand") {
			const containerId = side === "you" ? "youHand" : "aiHand";
			const cards = Array.from(document.querySelectorAll<HTMLElement>(`#${containerId} > .handCard`));
			if (cards.length) {
				const picked = cards.slice(Math.max(0, cards.length - count));
				handOrigins = picked.map((el) => ({
					rect: el.getBoundingClientRect(),
					imageSrc: side === "you" ? resolveCardElementFrontSrc(el) : sleeveSrc
				}));
			}
		}
		playPutCardBottomDeckAnimation({
			deckEl,
			sleeveSrc,
			source,
			count,
			handOrigins
		});
	}
}

function captureMulliganOrigins(): MulliganCardOrigin[] | null {
	const modal = document.getElementById("mulliganModal") as HTMLElement | null;
	const grid = document.getElementById("mulliganGrid") as HTMLElement | null;
	if (!modal || modal.style.display === "none" || !grid) return null;
	const cards = Array.from(grid.querySelectorAll<HTMLElement>(":scope > .card"));
	if (!cards.length) return null;
	pendingMulliganShowcase = true;
	return cards.map((cardEl, index) => ({
		rect: cardEl.getBoundingClientRect(),
		cardId: String(cardEl.dataset.cardId || ""),
		imageSrc: cardEl.querySelector<HTMLImageElement>(".slotCardImg")?.src || "",
		swapped: mulliganSelectedIndexes.has(index)
	}));
}

function triggerMulliganSwapIfNeeded(origins: MulliganCardOrigin[] | null, postMulliganHand: string[]): void {
	pendingMulliganShowcase = false;
	if (!origins || !origins.length) return;
	const modalEl = document.getElementById("mulliganModal") as HTMLElement | null;
	const gridEl = document.getElementById("mulliganGrid") as HTMLElement | null;
	const oppSwapped = lastOpponentMulliganSwapped;
	lastOpponentMulliganSwapped = 0;

	playMulliganShowcaseAnimation({
		modalEl,
		gridEl,
		origins,
		postMulliganHand,
		buildFanCard: (cardId, index, total) => {
			const cardEl = buildHandCard(cardId, false, undefined, { cardId, side: "you", lane: "hand", index });
			cardEl.draggable = false;
			cardEl.ondragstart = null;
			const half = Math.max((total - 1) / 2, 1);
			const offset = total > 1 ? (index - (total - 1) / 2) / half : 0;
			cardEl.style.setProperty("--mulligan-order", String(index + 1));
			cardEl.style.setProperty("--mulligan-angle", `${(offset * 8.5).toFixed(2)}deg`);
			cardEl.style.setProperty("--mulligan-arc", `${(offset * offset * 16).toFixed(1)}px`);
			return cardEl;
		},
		youDeckEl: document.getElementById("you-deck"),
		aiDeckEl: document.getElementById("ai-deck"),
		youSleeveSrc: resolveDeckSleeveSrc("you"),
		aiSleeveSrc: resolveDeckSleeveSrc("ai"),
		oppSwappedCount: oppSwapped,
		getFinalHandEls: () => {
			applyHandStackLayout("youHand");
			return Array.from(document.querySelectorAll<HTMLElement>("#youHand > .handCard"));
		},
		resolveFrontSrc: resolveCardElementFrontSrc
	});
}

function animateGameplayDeckDraws(
	previousPhase: string,
	nextPhase: string,
	previousMyHand: string[],
	nextMyHand: string[],
	previousMyDeckLen: number,
	nextMyDeckLen: number,
	previousEnemyHandLen: number,
	nextEnemyHandLen: number,
	previousEnemyDeckLen: number,
	nextEnemyDeckLen: number
): void {
	if (!previousPhase || previousPhase === "INITIATIVE" || previousPhase === "MULLIGAN" || nextPhase === "MULLIGAN" || isMulliganShowcaseRunning()) {
		pendingDrawCount.you = 0;
		pendingDrawCount.ai = 0;
		pendingBottomBeforeDraw.you = false;
		pendingBottomBeforeDraw.ai = false;
		return;
	}

	const queuedMyDraws = pendingDrawCount.you;
	const myBottomDelay = pendingBottomBeforeDraw.you;
	pendingDrawCount.you = 0;
	pendingBottomBeforeDraw.you = false;

	if (!isSpectator) {
		const newFlags = getNewHandEntryFlags(nextMyHand, previousMyHand);
		const shouldDraw = queuedMyDraws > 0 || (newFlags.some(Boolean) && nextMyDeckLen < previousMyDeckLen);
		if (shouldDraw) {
			applyHandStackLayout("youHand");
			const handEls = Array.from(document.querySelectorAll<HTMLElement>("#youHand > .handCard"));
			let targetEls = handEls.filter((_, idx) => !!newFlags[idx]);
			if (!targetEls.length && queuedMyDraws > 0 && handEls.length > 0) {
				targetEls = handEls.slice(Math.max(0, handEls.length - queuedMyDraws));
			}
			if (targetEls.length > 0) {
				playDeckDrawFlightAnimation({
					deckEl: document.getElementById("you-deck"),
					targetEls,
					sleeveSrc: resolveDeckSleeveSrc("you"),
					faceUp: true,
					resolveFrontSrc: resolveCardElementFrontSrc,
					initialDelayMs: myBottomDelay ? 520 : 0
				});
			}
		}
	} else {
		const count = Math.max(queuedMyDraws, nextMyDeckLen < previousMyDeckLen ? Math.max(0, nextMyHand.length - previousMyHand.length) : 0);
		if (count > 0) {
			applyHandStackLayout("youHand");
			const handEls = Array.from(document.querySelectorAll<HTMLElement>("#youHand > .handCard"));
			const targetEls = handEls.slice(Math.max(0, handEls.length - count));
			if (targetEls.length > 0) {
				playDeckDrawFlightAnimation({
					deckEl: document.getElementById("you-deck"),
					targetEls,
					sleeveSrc: resolveDeckSleeveSrc("you"),
					faceUp: false,
					initialDelayMs: myBottomDelay ? 520 : 0
				});
			}
		}
	}

	const queuedEnemyDraws = pendingDrawCount.ai;
	const enemyBottomDelay = pendingBottomBeforeDraw.ai;
	pendingDrawCount.ai = 0;
	pendingBottomBeforeDraw.ai = false;

	const enemyCount = Math.max(queuedEnemyDraws, nextEnemyDeckLen < previousEnemyDeckLen ? Math.max(0, nextEnemyHandLen - previousEnemyHandLen) : 0);
	if (enemyCount > 0) {
		applyHandStackLayout("aiHand");
		const aiEls = Array.from(document.querySelectorAll<HTMLElement>("#aiHand > .handCard"));
		const targetEls = aiEls.slice(Math.max(0, aiEls.length - enemyCount));
		if (targetEls.length > 0) {
			playDeckDrawFlightAnimation({
				deckEl: document.getElementById("ai-deck"),
				targetEls,
				sleeveSrc: resolveDeckSleeveSrc("ai"),
				faceUp: false,
				initialDelayMs: enemyBottomDelay ? 520 : 0
			});
		}
	}
}

function hideMulliganModal(): void {
	if (pendingMulliganShowcase || isMulliganShowcaseRunning()) return;
	const modal = document.getElementById("mulliganModal") as HTMLElement | null;
	if (modal) {
		modal.classList.remove("is-resolving-mulligan");
		modal.style.display = "none";
	}
}

function getSlotDieFiliation(state: any, targetSlot: "p1" | "p2"): DieFiliation {
	const playerGame = targetSlot === "p1" ? state?.game?.p1 : state?.game?.p2;
	const leaderId = String(playerGame?.leaderId || "").trim();
	const leader = leaderId ? resolveCard(leaderId) : undefined;
	let avatarId = "";
	const players = state?.players;
	if (players && typeof players.forEach === "function") {
		players.forEach((p: any) => {
			if (String(p?.slot || "") === targetSlot && p?.avatarId) avatarId = String(p.avatarId);
		});
	}
	const source = [
		String(playerGame?.filiacao || ""),
		String(leader?.filiacao || ""),
		String(leader?.classe || ""),
		leaderId,
		avatarId
	].filter(Boolean).join(" ");
	return resolveDieFiliation(source);
}

let lastInitiativeState: any = null;

function syncInitiativeUi(state: any): void {
	const modal = document.getElementById("initiativeModal") as HTMLElement | null;
	const intro = document.getElementById("initiativeIntro") as HTMLElement | null;
	const rollButton = document.getElementById("initiativeRollButton") as HTMLButtonElement | null;
	const choiceActions = document.getElementById("initiativeChoiceActions") as HTMLElement | null;
	const youDie = document.getElementById("initiativeYouDie") as HTMLElement | null;
	const opponentDie = document.getElementById("initiativeOpponentDie") as HTMLElement | null;
	const youValue = document.getElementById("initiativeYouValue") as HTMLElement | null;
	const opponentValue = document.getElementById("initiativeOpponentValue") as HTMLElement | null;
	const opponentName = document.getElementById("initiativeOpponentName") as HTMLElement | null;
	const youLabelEl = document.querySelector<HTMLElement>("#initiativeYouRoll > strong");
	const youDieValue = youDie?.querySelector(".initiativeDieValue") as HTMLElement | null;
	const opponentDieValue = opponentDie?.querySelector(".initiativeDieValue") as HTMLElement | null;
	if (!modal || !intro || !rollButton || !choiceActions || !youDie || !opponentDie || !youValue || !opponentValue || !opponentName || !youDieValue || !opponentDieValue) return;
	const active = !!slot && String(state?.phase || "") === "INITIATIVE";
	if (!active) {
		lastInitiativeState = null;
		modal.style.display = "none";
		syncInitiativeDice3D(
			false,
			youDie,
			{ roll: 0, rolling: false, outcome: "idle", filiation: "neutral" },
			opponentDie,
			{ roll: 0, rolling: false, outcome: "idle", filiation: "neutral" }
		);
		return;
	}
	lastInitiativeState = state;
	const mySlot: "p1" | "p2" = slot === "p2" ? "p2" : "p1";
	const opponentSlot: "p1" | "p2" = mySlot === "p1" ? "p2" : "p1";
	const status = String(state?.initiativeStatus || "WAITING");
	const p1Roll = Number(state?.p1InitiativeRoll || 0);
	const p2Roll = Number(state?.p2InitiativeRoll || 0);
	const myRoll = mySlot === "p1" ? p1Roll : p2Roll;
	const opponentRoll = mySlot === "p1" ? p2Roll : p1Roll;
	const myDisplayName = getPublicPlayerName(state, mySlot);
	const oppDisplayName = getPublicPlayerName(state, opponentSlot);
	if (youLabelEl) youLabelEl.textContent = isSpectator ? myDisplayName : "Você";
	opponentName.textContent = oppDisplayName;
	const winnerSlot = String(state?.initiativeWinnerSlot || "");
	const iWon = winnerSlot === mySlot;
	const hasBothRolls = !!winnerSlot && !!myRoll && !!opponentRoll;

	modal.style.display = "flex";
	syncInitiativeDice3D(
		true,
		youDie,
		{
			roll: myRoll,
			rolling: (status === "ROLLING" || status === "TIE") && !myRoll,
			outcome: hasBothRolls ? (iWon ? "winner" : "loser") : "idle",
			filiation: getSlotDieFiliation(state, mySlot)
		},
		opponentDie,
		{
			roll: opponentRoll,
			rolling: (status === "ROLLING" || status === "TIE") && !opponentRoll,
			outcome: hasBothRolls ? (!iWon ? "winner" : "loser") : "idle",
			filiation: getSlotDieFiliation(state, opponentSlot)
		},
		() => {
			if (lastInitiativeState) syncInitiativeUi(lastInitiativeState);
		}
	);

	const { mySettled, oppSettled } = getInitiativeDiceSettledState(myRoll, opponentRoll);
	const myThrowing = !!myRoll && !mySettled;
	const oppThrowing = !!opponentRoll && !oppSettled;
	const anyThrowing = myThrowing || oppThrowing;
	const resultVisible = hasBothRolls && mySettled && oppSettled;
	const rolling = status === "ROLLING" && (!myRoll || !opponentRoll);

	youDie.classList.toggle("is-rolling", (rolling && !myRoll) || myThrowing);
	opponentDie.classList.toggle("is-rolling", (rolling && !opponentRoll) || oppThrowing);
	youDie.classList.toggle("is-winner", resultVisible && iWon);
	youDie.classList.toggle("is-loser", resultVisible && !iWon);
	opponentDie.classList.toggle("is-winner", resultVisible && !iWon);
	opponentDie.classList.toggle("is-loser", resultVisible && iWon);
	youValue.classList.toggle("is-winner", resultVisible && iWon);
	youValue.classList.toggle("is-loser", resultVisible && !iWon);
	opponentValue.classList.toggle("is-winner", resultVisible && !iWon);
	opponentValue.classList.toggle("is-loser", resultVisible && iWon);

	const shownMyRoll = myRoll && mySettled ? String(myRoll) : "";
	const shownOppRoll = opponentRoll && oppSettled ? String(opponentRoll) : "";
	const selfPrefix = isSpectator ? `Dado de ${myDisplayName}` : "Seu dado";
	youDieValue.textContent = shownMyRoll || "D20";
	opponentDieValue.textContent = shownOppRoll || "D20";
	youDie.setAttribute("aria-label", shownMyRoll ? `${selfPrefix}: ${shownMyRoll}` : `${selfPrefix}: aguardando resultado`);
	opponentDie.setAttribute("aria-label", shownOppRoll ? `Dado de ${oppDisplayName}: ${shownOppRoll}` : `Dado de ${oppDisplayName}: aguardando resultado`);
	youValue.textContent = shownMyRoll || (myThrowing ? "…" : "—");
	opponentValue.textContent = shownOppRoll || (oppThrowing ? "…" : "—");

	choiceActions.style.display = !isSpectator && status === "CHOOSING" && iWon && !anyThrowing ? "flex" : "none";
	rollButton.style.display = !isSpectator && status === "ROLLING" && !myRoll ? "" : "none";
	rollButton.disabled = isSpectator || !!myRoll;

	const winnerName = iWon ? myDisplayName : oppDisplayName;
	if (anyThrowing) intro.textContent = "Os dados estão rolando sobre a mesa...";
	else if (status === "WAITING") intro.textContent = "Aguardando os dois jogadores para iniciar a disputa.";
	else if (isSpectator) {
		if (status === "ROLLING") intro.textContent = "Os jogadores estão lançando o D20 de iniciativa...";
		else if (status === "TIE") intro.textContent = "Empate na iniciativa! Lançando os dados novamente...";
		else if (status === "CHOOSING") intro.textContent = `${winnerName} venceu a iniciativa e está escolhendo quem começa.`;
		else if (status === "RESOLVED") intro.textContent = `${winnerName} venceu a iniciativa.`;
	} else if (status === "ROLLING") intro.textContent = myRoll ? "Você rolou. Aguardando a rolagem do oponente." : "Lance seu D20 na mesa. O maior resultado escolhe quem começa.";
	else if (status === "TIE") intro.textContent = "Empate na iniciativa! Lançando os dados novamente...";
	else if (status === "CHOOSING") intro.textContent = iWon ? "Você venceu a iniciativa. Escolha a ordem de jogo." : "Seu oponente venceu a iniciativa e está escolhendo a ordem.";
	else if (status === "RESOLVED") intro.textContent = iWon ? "Você venceu a iniciativa e começa a partida." : "Seu oponente venceu a iniciativa e começa a partida.";
}

function clearMulliganCountdown(resetDeadline = true): void {
	if (activeMulliganTimer) {
		window.clearInterval(activeMulliganTimer);
		activeMulliganTimer = null;
	}
	if (resetDeadline) currentMulliganDeadlineAt = 0;
	const timer = document.getElementById("mulliganTimer") as HTMLElement | null;
	if (!timer) return;
	timer.style.display = "none";
	timer.classList.remove("is-danger");
}

function syncMulliganCountdown(deadlineAt: number): void {
	const timer = document.getElementById("mulliganTimer") as HTMLElement | null;
	if (!timer || deadlineAt <= 0) {
		clearMulliganCountdown(deadlineAt <= 0);
		return;
	}
	currentMulliganDeadlineAt = deadlineAt;
	const render = () => {
		const remainingMs = Math.max(0, currentMulliganDeadlineAt - Date.now());
		const remaining = Math.max(0, Math.ceil(remainingMs / 1000));
		timer.style.display = "block";
		timer.textContent = `Tempo restante: ${remaining}s`;
		timer.classList.toggle("is-danger", remaining <= 10);
		if (remainingMs <= 0 && activeMulliganTimer) {
			window.clearInterval(activeMulliganTimer);
			activeMulliganTimer = null;
		}
	};
	if (activeMulliganTimer) window.clearInterval(activeMulliganTimer);
	render();
	activeMulliganTimer = window.setInterval(render, 250);
}

function updateMulliganModal(hand: string[], submitted: boolean, opponentReady: boolean): void {
	const modal = document.getElementById("mulliganModal") as HTMLElement | null;
	const intro = document.getElementById("mulliganIntro") as HTMLElement | null;
	const counter = document.getElementById("mulliganCount") as HTMLElement | null;
	const grid = document.getElementById("mulliganGrid") as HTMLElement | null;
	const button = document.getElementById("mulliganConfirmButton") as HTMLButtonElement | null;
	if (!modal || !intro || !counter || !grid || !button) return;
	for (const index of Array.from(mulliganSelectedIndexes)) {
		if (index < 0 || index >= hand.length) mulliganSelectedIndexes.delete(index);
	}
	const selectedCount = mulliganSelectedIndexes.size;
	intro.textContent = submitted
		? "Mulligan confirmado. Aguardando oponente concluir a troca."
		: opponentReady
			? "Seu oponente já confirmou. Selecione de 0 a 5 cartas para trocar."
			: "Selecione de 0 a 5 cartas da mão inicial para trocar. As cartas escolhidas vão para o fundo do deck, você compra a mesma quantidade do topo e então o baralho é embaralhado.";
	counter.textContent = `${selectedCount} carta${selectedCount === 1 ? "" : "s"} selecionada${selectedCount === 1 ? "" : "s"}`;
	button.disabled = submitted;
	button.textContent = submitted ? "Aguardando oponente..." : (selectedCount > 0 ? `Trocar ${selectedCount} carta${selectedCount === 1 ? "" : "s"}` : "Manter mão");
	const boardEl = document.getElementById("board");
	if (boardEl && typeof boardEl.getBoundingClientRect === "function" && modal.style?.setProperty) {
		const rect = boardEl.getBoundingClientRect();
		const viewW = document.documentElement?.clientWidth || 0;
		if (rect.width > 180 && viewW > 0) {
			modal.style.setProperty("--board-center-offset-x", `${Math.round(rect.left + rect.width / 2 - viewW / 2)}px`);
		}
	}
	const count = hand.length;
	const half = Math.max((count - 1) / 2, 1);
	if (grid.style?.setProperty) {
		grid.style.setProperty("--mulligan-count", String(count));
	}
	grid.innerHTML = "";
	hand.forEach((cardId, index) => {
		const cardEl = buildHandCard(
			cardId,
			mulliganSelectedIndexes.has(index),
			submitted ? undefined : () => {
				if (mulliganSelectedIndexes.has(index)) mulliganSelectedIndexes.delete(index);
				else if (mulliganSelectedIndexes.size < 5) mulliganSelectedIndexes.add(index);
				updateMulliganModal(hand, false, opponentReady);
			},
			{ cardId, side: "you", lane: "hand", index }
		);
		cardEl.draggable = false;
		cardEl.ondragstart = null;
		if (cardEl?.style?.setProperty) {
			const offset = count > 1 ? (index - (count - 1) / 2) / half : 0;
			cardEl.style.setProperty("--mulligan-order", String(index + 1));
			cardEl.style.setProperty("--mulligan-angle", `${(offset * 8.5).toFixed(2)}deg`);
			cardEl.style.setProperty("--mulligan-arc", `${(offset * offset * 16).toFixed(1)}px`);
		}
		grid.appendChild(cardEl);
	});
	modal.style.display = "flex";
}

function syncMulliganOrder(starterSlot: string): void {
	const notice = document.getElementById("mulliganOrder");
	const badge = document.getElementById("mulliganOrderBadge");
	const title = document.getElementById("mulliganOrderTitle");
	const description = document.getElementById("mulliganOrderDescription");
	if (!notice || !badge || !title || !description) return;
	notice.hidden = isSpectator || !slot || !["p1", "p2"].includes(starterSlot);
	if (notice.hidden) return;
	const first = starterSlot === slot;
	notice.dataset.order = first ? "odd" : "even";
	badge.textContent = first ? "ÍMPAR" : "PAR";
	title.textContent = first ? "Você joga primeiro" : "Você joga em segundo";
	description.textContent = first
		? "Comece com 1 Fragmento. Sua curva base: 1 → 3 → 5 → 7 → 9 → 10."
		: "Comece com 2 Fragmentos. Sua curva base: 2 → 4 → 6 → 8 → 10.";
}

function syncMulliganUi(state: any, hand: string[]): void {
	const phase = String(state?.game?.phase || "");
	if (isSpectator || !slot || phase !== "MULLIGAN") {
		mulliganSubmitted = false;
		mulliganSelectedIndexes.clear();
		clearMulliganCountdown();
		hideMulliganModal();
		syncMulliganOrder("");
		return;
	}
	const localDone = slot === "p1" ? !!state?.game?.p1MulliganDone : !!state?.game?.p2MulliganDone;
	const opponentDone = slot === "p1" ? !!state?.game?.p2MulliganDone : !!state?.game?.p1MulliganDone;
	const deadlineAt = Number(state?.game?.mulliganDeadlineAt || 0);
	mulliganSubmitted = localDone;
	syncMulliganOrder(String(state?.game?.starterSlot || ""));
	syncMulliganCountdown(deadlineAt);
	updateMulliganModal(hand, localDone, opponentDone);
}

function submitMulliganSelection(): void {
	if (isSpectator || !room || currentPhase !== "MULLIGAN" || mulliganSubmitted) return;
	const indices = Array.from(mulliganSelectedIndexes).sort((left, right) => left - right);
	mulliganSubmitted = true;
	updateMulliganModal(currentMyHand, true, false);
	room.send("submit_mulligan", { indices });
}

function buildBackCard(side: BattleSide, cardId?: string): HTMLDivElement {
	const back = document.createElement("div");
	back.className = "card handCard slotCard slotCardBack";
	if (cardId) back.dataset.cardId = cardId;
	const image = document.createElement("img");
	image.className = "slotCardImg";
	setThumbnailSource(image, cardBackAssetForSide(side));
	image.alt = "Carta";
	image.decoding = "async";
	image.loading = "lazy";
	back.appendChild(image);
	return back;
}

function getNewHandEntryFlags(nextCards: string[], previousCards: string[]): boolean[] {
	const previousCounts = new Map<string, number>();
	for (const cardId of previousCards) {
		previousCounts.set(cardId, (previousCounts.get(cardId) || 0) + 1);
	}
	return nextCards.map((cardId) => {
		const remaining = previousCounts.get(cardId) || 0;
		if (remaining > 0) {
			previousCounts.set(cardId, remaining - 1);
			return false;
		}
		return true;
	});
}

function sameStringArray(left: string[], right: string[]): boolean {
	if (left.length !== right.length) return false;
	for (let index = 0; index < left.length; index += 1) {
		if (left[index] !== right[index]) return false;
	}
	return true;
}

function listRemovedCards(previousCards: string[], nextCards: string[]): string[] {
	const nextCounts = new Map<string, number>();
	for (const cardId of nextCards) nextCounts.set(cardId, (nextCounts.get(cardId) || 0) + 1);
	const removed: string[] = [];
	for (const cardId of previousCards) {
		const remaining = nextCounts.get(cardId) || 0;
		if (remaining > 0) {
			nextCounts.set(cardId, remaining - 1);
			continue;
		}
		removed.push(cardId);
	}
	return removed;
}

function listAddedCards(previousCards: string[], nextCards: string[]): string[] {
	const previousCounts = new Map<string, number>();
	for (const cardId of previousCards) previousCounts.set(cardId, (previousCounts.get(cardId) || 0) + 1);
	const added: string[] = [];
	for (const cardId of nextCards) {
		const remaining = previousCounts.get(cardId) || 0;
		if (remaining > 0) {
			previousCounts.set(cardId, remaining - 1);
			continue;
		}
		added.push(cardId);
	}
	return added;
}

function captureHandTransferSnapshots(containerId: "youHand" | "aiHand"): Map<string, HandTransferSnapshot[]> {
	const container = document.getElementById(containerId);
	const snapshots = new Map<string, HandTransferSnapshot[]>();
	if (!container) return snapshots;
	for (const node of Array.from(container.querySelectorAll(":scope > [data-card-id]"))) {
		const el = node as HTMLElement;
		const cardId = String(el.dataset.cardId || "").trim();
		if (!cardId) continue;
		const image = el.querySelector("img") as HTMLImageElement | null;
		const entry: HandTransferSnapshot = {
			cardId,
			originRect: el.getBoundingClientRect(),
			imageSrc: String(image?.src || "")
		};
		const bucket = snapshots.get(cardId) || [];
		bucket.push(entry);
		snapshots.set(cardId, bucket);
	}
	return snapshots;
}

function takeHandTransferSnapshot(snapshots: Map<string, HandTransferSnapshot[]>, cardId: string): HandTransferSnapshot | null {
	const bucket = snapshots.get(cardId);
	if (!bucket?.length) return null;
	const snapshot = bucket.shift() || null;
	if (!bucket.length) snapshots.delete(cardId);
	return snapshot;
}

function consumeRemovedHandCard(removedCounts: Map<string, number>, cardId: string): boolean {
	const remaining = removedCounts.get(cardId) || 0;
	if (remaining <= 0) return false;
	if (remaining === 1) removedCounts.delete(cardId);
	else removedCounts.set(cardId, remaining - 1);
	return true;
}

function animateHandTransferFromSnapshot(snapshots: Map<string, HandTransferSnapshot[]>, cardId: string, targetEl: Element | null): void {
	const snapshot = takeHandTransferSnapshot(snapshots, cardId);
	if (!snapshot || !targetEl) return;
	animateCardTransfer(snapshot.originRect, targetEl, { imageSrc: snapshot.imageSrc, fadeOut: false, durationMs: 280 });
}

function takeAnyHandTransferSnapshot(snapshots: Map<string, HandTransferSnapshot[]>): HandTransferSnapshot | null {
	for (const [cardId, bucket] of snapshots) {
		if (!bucket.length) continue;
		const snapshot = bucket.shift() || null;
		if (!bucket.length) snapshots.delete(cardId);
		return snapshot;
	}
	return null;
}

function animateAnyHandTransferFromSnapshot(snapshots: Map<string, HandTransferSnapshot[]>, targetEl: Element | null): void {
	const snapshot = takeAnyHandTransferSnapshot(snapshots);
	if (!snapshot || !targetEl) return;
	animateCardTransfer(snapshot.originRect, targetEl, { imageSrc: snapshot.imageSrc, fadeOut: false, durationMs: 280 });
}

function animateVisibleHandTransfers(
	snapshots: Map<string, HandTransferSnapshot[]>,
	prefix: "you" | "ai",
	previousHand: string[],
	nextHand: string[],
	previousField: string[],
	nextField: string[],
	previousSupport: string[],
	nextSupport: string[],
	previousEnv: string | null,
	nextEnv: string | null,
	previousGrave: string[],
	nextGrave: string[],
	previousBanished: string[],
	nextBanished: string[]
): void {
	if (!previousHand.length) return;
	const removedCounts = new Map<string, number>();
	for (const cardId of listRemovedCards(previousHand, nextHand)) {
		removedCounts.set(cardId, (removedCounts.get(cardId) || 0) + 1);
	}
	if (!removedCounts.size) return;

	for (let index = 0; index < nextField.length; index += 1) {
		const cardId = String(nextField[index] || "").trim();
		if (!cardId || previousField[index] === cardId || !consumeRemovedHandCard(removedCounts, cardId)) continue;
		animateHandTransferFromSnapshot(snapshots, cardId, document.querySelector(`#${prefix}-ally-${index} > .card`));
	}
	for (let index = 0; index < nextSupport.length; index += 1) {
		const cardId = String(nextSupport[index] || "").trim();
		if (!cardId || previousSupport[index] === cardId || !consumeRemovedHandCard(removedCounts, cardId)) continue;
		animateHandTransferFromSnapshot(snapshots, cardId, document.querySelector(`#${prefix}-support-${index} > .card`));
	}
	if (nextEnv && nextEnv !== previousEnv && consumeRemovedHandCard(removedCounts, nextEnv)) {
		animateHandTransferFromSnapshot(snapshots, nextEnv, document.querySelector(`#${prefix}-env > .card`));
	}
	for (const cardId of listAddedCards(previousGrave, nextGrave)) {
		if (!consumeRemovedHandCard(removedCounts, cardId)) continue;
		animateHandTransferFromSnapshot(snapshots, cardId, document.querySelector(`#${prefix}-grave > .deckVisualCard:last-of-type`) || document.getElementById(`${prefix}-grave`));
	}
	for (const cardId of listAddedCards(previousBanished, nextBanished)) {
		if (!consumeRemovedHandCard(removedCounts, cardId)) continue;
		animateHandTransferFromSnapshot(snapshots, cardId, document.querySelector(`#${prefix}-banished > .deckVisualCard:last-of-type`) || document.getElementById(`${prefix}-banished`));
	}
}

function animateHiddenHandTransfers(
	snapshots: Map<string, HandTransferSnapshot[]>,
	prefix: "you" | "ai",
	previousHand: string[],
	nextHand: string[],
	previousField: string[],
	nextField: string[],
	previousSupport: string[],
	nextSupport: string[],
	previousEnv: string | null,
	nextEnv: string | null,
	previousGrave: string[],
	nextGrave: string[],
	previousBanished: string[],
	nextBanished: string[]
): void {
	let flightsRemaining = Math.max(0, previousHand.length - nextHand.length);
	if (!flightsRemaining) return;
	const tryAnimate = (targetEl: Element | null) => {
		if (flightsRemaining <= 0) return;
		animateAnyHandTransferFromSnapshot(snapshots, targetEl);
		flightsRemaining -= 1;
	};
	for (let index = 0; index < nextField.length; index += 1) {
		if (!nextField[index] || previousField[index] === nextField[index]) continue;
		tryAnimate(document.querySelector(`#${prefix}-ally-${index} > .card`));
	}
	for (let index = 0; index < nextSupport.length; index += 1) {
		if (!nextSupport[index] || previousSupport[index] === nextSupport[index]) continue;
		tryAnimate(document.querySelector(`#${prefix}-support-${index} > .card`));
	}
	if (nextEnv && nextEnv !== previousEnv) tryAnimate(document.querySelector(`#${prefix}-env > .card`));
	for (let index = 0; index < listAddedCards(previousGrave, nextGrave).length; index += 1) {
		tryAnimate(document.querySelector(`#${prefix}-grave > .deckVisualCard:last-of-type`) || document.getElementById(`${prefix}-grave`));
	}
	for (let index = 0; index < listAddedCards(previousBanished, nextBanished).length; index += 1) {
		tryAnimate(document.querySelector(`#${prefix}-banished > .deckVisualCard:last-of-type`) || document.getElementById(`${prefix}-banished`));
	}
}

function queueLanePileFlights(zoneId: "you-field" | "ai-field" | "you-support" | "ai-support", cardIds: string[]): void {
	const queue = pendingLanePileFlights[zoneId];
	queue.clear();
	for (const cardId of cardIds) {
		if (!cardId) continue;
		queue.set(cardId, (queue.get(cardId) || 0) + 1);
	}
	}

function consumeLanePileFlight(zoneId: "you-field" | "ai-field" | "you-support" | "ai-support", cardId: string): boolean {
	const queue = pendingLanePileFlights[zoneId];
	const remaining = queue.get(cardId) || 0;
	if (remaining <= 0) return false;
	if (remaining === 1) queue.delete(cardId);
	else queue.set(cardId, remaining - 1);
	return true;
}

function captureLaneTransferSnapshots(zoneIds: Array<"you-field" | "ai-field" | "you-support" | "ai-support">): Map<string, LaneTransferSnapshot[]> {
	const snapshots = new Map<string, LaneTransferSnapshot[]>();
	for (const zoneId of zoneIds) {
		const zone = document.getElementById(zoneId);
		if (!zone) continue;
		for (const slot of Array.from(zone.children)) {
			const cardEl = (slot as HTMLElement).querySelector(":scope > .card") as HTMLElement | null;
			if (!cardEl) continue;
			const cardId = String(cardEl.dataset.cardId || "").trim();
			if (!cardId) continue;
			const image = cardEl.querySelector("img") as HTMLImageElement | null;
			const entry: LaneTransferSnapshot = {
				cardId,
				originRect: cardEl.getBoundingClientRect(),
				imageSrc: String(image?.src || ""),
				zoneId
			};
			const bucket = snapshots.get(cardId) || [];
			bucket.push(entry);
			snapshots.set(cardId, bucket);
		}
	}
	return snapshots;
}

function takeLaneTransferSnapshot(snapshots: Map<string, LaneTransferSnapshot[]>, preferredZoneId: "you-field" | "ai-field" | "you-support" | "ai-support", cardId: string): LaneTransferSnapshot | null {
	const bucket = snapshots.get(cardId);
	if (!bucket?.length) return null;
	const preferredIndex = bucket.findIndex((entry) => entry.zoneId === preferredZoneId);
	const index = preferredIndex >= 0 ? preferredIndex : 0;
	const [snapshot] = bucket.splice(index, 1);
	if (!bucket.length) snapshots.delete(cardId);
	return snapshot || null;
}

function animateBoardPileTransferFromSnapshot(
	snapshots: Map<string, LaneTransferSnapshot[]>,
	preferredZoneId: "you-field" | "ai-field" | "you-support" | "ai-support",
	cardId: string,
	targetEl: Element | null
): void {
	const snapshot = takeLaneTransferSnapshot(snapshots, preferredZoneId, cardId);
	if (!snapshot || !targetEl) return;
	animateCardTransfer(snapshot.originRect, targetEl, { imageSrc: snapshot.imageSrc, fadeOut: false, durationMs: 300 });
}

function animateBoardPileTransfers(
	snapshots: Map<string, LaneTransferSnapshot[]>,
	fieldZoneId: "you-field" | "ai-field",
	supportZoneId: "you-support" | "ai-support",
	previousField: string[],
	nextField: string[],
	previousSupport: string[],
	nextSupport: string[],
	previousGrave: string[],
	nextGrave: string[],
	previousBanished: string[],
	nextBanished: string[],
	graveTargetEl: Element | null,
	banishedTargetEl: Element | null
): void {
	const removedField = listRemovedCards(previousField, nextField);
	const removedSupport = listRemovedCards(previousSupport, nextSupport);
	if (!removedField.length && !removedSupport.length) return;
	const removedFieldCounts = new Map<string, number>();
	for (const cardId of removedField) removedFieldCounts.set(cardId, (removedFieldCounts.get(cardId) || 0) + 1);
	const removedSupportCounts = new Map<string, number>();
	for (const cardId of removedSupport) removedSupportCounts.set(cardId, (removedSupportCounts.get(cardId) || 0) + 1);

	const playTransfer = (cardId: string, targetEl: Element | null) => {
		if (consumeRemovedHandCard(removedFieldCounts, cardId)) {
			animateBoardPileTransferFromSnapshot(snapshots, fieldZoneId, cardId, targetEl);
			return;
		}
		if (consumeRemovedHandCard(removedSupportCounts, cardId)) {
			animateBoardPileTransferFromSnapshot(snapshots, supportZoneId, cardId, targetEl);
		}
	};

	for (const cardId of listAddedCards(previousGrave, nextGrave)) playTransfer(cardId, graveTargetEl);
	for (const cardId of listAddedCards(previousBanished, nextBanished)) playTransfer(cardId, banishedTargetEl);
}

function getBoardCardsMovingToPiles(
	previousField: string[],
	nextField: string[],
	previousSupport: string[],
	nextSupport: string[],
	previousGrave: string[],
	nextGrave: string[],
	previousBanished: string[],
	nextBanished: string[]
): { field: string[]; support: string[] } {
	const fieldCounts = new Map<string, number>();
	for (const cardId of listRemovedCards(previousField, nextField)) fieldCounts.set(cardId, (fieldCounts.get(cardId) || 0) + 1);
	const supportCounts = new Map<string, number>();
	for (const cardId of listRemovedCards(previousSupport, nextSupport)) supportCounts.set(cardId, (supportCounts.get(cardId) || 0) + 1);
	const field: string[] = [];
	const support: string[] = [];
	const addedToPiles = [
		...listAddedCards(previousGrave, nextGrave),
		...listAddedCards(previousBanished, nextBanished)
	];
	for (const cardId of addedToPiles) {
		if (consumeRemovedHandCard(fieldCounts, cardId)) {
			field.push(cardId);
			continue;
		}
		if (consumeRemovedHandCard(supportCounts, cardId)) support.push(cardId);
	}
	return { field, support };
}

function pileCards(side: BattleSide, which: "deck" | "grave" | "banished"): string[] {
	if (side === "you") {
		if (which === "deck") return currentMyDeck;
		if (which === "grave") return currentMyGrave;
		return currentMyBanished;
	}
	if (which === "deck") return currentEnemyDeck;
	if (which === "grave") return currentEnemyGrave;
	return currentEnemyBanished;
}

function attachedEquipCards(side: BattleSide, targetPos: number | null): string[] {
	const supports = side === "you" ? currentMySupport : currentEnemySupport;
	const supportAttach = side === "you" ? currentMySupportAttach : currentEnemySupportAttach;
	const expectedTarget = targetPos == null ? -1 : targetPos;
	const out: string[] = [];
	for (let index = 0; index < supports.length; index += 1) {
		const supportCardId = String(supports[index] || "").trim();
		if (!supportCardId) continue;
		if (Number(supportAttach[index] ?? -2) !== expectedTarget) continue;
		if (getCardKind(supportCardId) !== "equip") continue;
		out.push(supportCardId);
	}
	return out;
}

function appendEquipAttachTag(cardEl: HTMLElement, side: BattleSide, targetPos: number | null): void {
	const equips = attachedEquipCards(side, targetPos);
	if (!equips.length) return;
	const tag = document.createElement("div");
	tag.className = "equipAttachTag";
	tag.textContent = `⚙${equips.length}`;
	tag.title = `Equipado por: ${equips.join(", ")}`;
	cardEl.appendChild(tag);
}

function getSupportCounterForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMySupportCounters : currentEnemySupportCounters;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) && value > 0 ? value : 0;
}

function appendSupportCounterTag(cardEl: HTMLElement, value: number): void {
	if (!Number.isFinite(value) || value <= 0) return;
	const tag = document.createElement("div");
	tag.className = "equipAttachTag";
	tag.textContent = `✦${value}`;
	tag.title = `Cartas deslocadas por este efeito: ${value}`;
	cardEl.appendChild(tag);
}

function appendAllyStatsBar(cardEl: HTMLElement, values: { hp: number; maxHp: number; attack: number; resistance: number }): void {
	const bar = document.createElement("div");
	bar.className = "allyStatsRow";
	const hpTag = document.createElement("div");
	hpTag.className = "allyStatTag allyStatTag--hp";
	if (values.maxHp > 0 && values.hp / values.maxHp <= 0.5) hpTag.classList.add("low");
	const hpIcon = document.createElement("span");
	hpIcon.className = "allyStatIcon";
	hpIcon.textContent = "❤";
	const hpValue = document.createElement("span");
	hpValue.className = "allyStatValue";
	hpValue.textContent = String(values.hp);
	hpTag.appendChild(hpIcon);
	hpTag.appendChild(hpValue);

	const attackTag = document.createElement("div");
	attackTag.className = "allyStatTag allyStatTag--attack";
	const attackIcon = document.createElement("span");
	attackIcon.className = "allyStatIcon";
	attackIcon.textContent = "⚔";
	const attackValue = document.createElement("span");
	attackValue.className = "allyStatValue";
	attackValue.textContent = String(values.attack);
	attackTag.appendChild(attackIcon);
	attackTag.appendChild(attackValue);
	bar.appendChild(attackTag);

	const resistanceTag = document.createElement("div");
	resistanceTag.className = "allyStatTag allyStatTag--resistance";
	const resistanceIcon = document.createElement("span");
	resistanceIcon.className = "allyStatIcon";
	resistanceIcon.textContent = "🛡";
	const resistanceValue = document.createElement("span");
	resistanceValue.className = "allyStatValue";
	resistanceValue.textContent = String(values.resistance);
	resistanceTag.appendChild(resistanceIcon);
	resistanceTag.appendChild(resistanceValue);
	bar.appendChild(resistanceTag);
	bar.appendChild(hpTag);

	cardEl.appendChild(bar);
}

function appendChosenStatsBar(cardEl: HTMLElement, values: { hp: number; maxHp: number; resistance: number }): void {
	const bar = document.createElement("div");
	bar.className = "allyStatsRow chosenStatsRow";

	const hpTag = document.createElement("div");
	hpTag.className = "allyStatTag allyStatTag--hp";
	if (values.maxHp > 0 && values.hp / values.maxHp <= 0.5) hpTag.classList.add("low");
	const hpIcon = document.createElement("span");
	hpIcon.className = "allyStatIcon";
	hpIcon.textContent = "❤";
	const hpValue = document.createElement("span");
	hpValue.className = "allyStatValue";
	hpValue.textContent = String(values.hp);
	hpTag.appendChild(hpIcon);
	hpTag.appendChild(hpValue);
	bar.appendChild(hpTag);

	if (Number.isFinite(values.resistance) && values.resistance > 0) {
		const resistanceTag = document.createElement("div");
		resistanceTag.className = "allyStatTag allyStatTag--resistance";
		const resistanceIcon = document.createElement("span");
		resistanceIcon.className = "allyStatIcon";
		resistanceIcon.textContent = "🛡";
		const resistanceValue = document.createElement("span");
		resistanceValue.className = "allyStatValue";
		resistanceValue.textContent = String(values.resistance);
		resistanceTag.appendChild(resistanceIcon);
		resistanceTag.appendChild(resistanceValue);
		bar.appendChild(resistanceTag);
	}

	cardEl.appendChild(bar);
}

function pileLabel(which: "deck" | "grave" | "banished"): string {
	if (which === "deck") return "Baralho";
	if (which === "grave") return "Cemitério";
	return "Deslocadas";
}

function renderPileModal(): void {
	const modal = document.getElementById("pileModal") as HTMLElement | null;
	const title = document.getElementById("pileTitle");
	const grid = document.getElementById("pileGrid") as HTMLElement | null;
	if (!modal || !title || !grid) return;
	const sideLabel = activePileSide === "you" ? "Você" : "Oponente";
	title.textContent = `${sideLabel} • ${pileLabel(activePileWhich)}`;
	const cards = pileCards(activePileSide, activePileWhich);
	const hideFace = activePileWhich === "deck" && !isMatchFinished;
	const renderKey = JSON.stringify([activePileSide, activePileWhich, hideFace,
		cards.map(cardId => [cardId, hideFace ? cardBackAssetForSide(activePileSide) : resolveCard(cardId)?.img])]);
	if (grid.dataset.renderKey === renderKey) return;
	grid.dataset.renderKey = renderKey;
	grid.innerHTML = "";
	grid.style.display = "grid";
	grid.style.gridTemplateColumns = "repeat(auto-fill, minmax(63px, 1fr))";
	grid.style.gap = "8px";

	const box = modal.querySelector(".modalBox") as HTMLElement | null;
	if (!box) return;
	let tabs = box.querySelector("#pileTabs") as HTMLElement | null;
	if (!tabs) {
		tabs = document.createElement("div");
		tabs.id = "pileTabs";
		tabs.style.display = "flex";
		tabs.style.gap = "8px";
		tabs.style.margin = "0 0 10px 0";
		const header = title.parentElement;
		if (header && header.nextElementSibling) box.insertBefore(tabs, header.nextElementSibling);
		else box.appendChild(tabs);
	}
	tabs.innerHTML = "";
	for (const which of ["deck", "grave", "banished"] as const) {
		const tab = document.createElement("button");
		tab.type = "button";
		tab.className = "btn";
		tab.textContent = pileLabel(which);
		if (which === activePileWhich) tab.classList.add("primary");
		tab.onclick = () => {
			activePileWhich = which;
			renderPileModal();
		};
		tabs.appendChild(tab);
	}

	if (!cards.length) {
		const empty = document.createElement("div");
		empty.style.opacity = "0.75";
		empty.style.fontSize = "12px";
		empty.textContent = "Sem cartas nesta pilha.";
		grid.appendChild(empty);
		return;
	}

	for (let index = cards.length - 1; index >= 0; index -= 1) {
		const cardId = String(cards[index] || "").trim();
		if (!cardId) continue;
		const card = resolveCard(cardId);
		const hideFace = activePileWhich === "deck" && !isMatchFinished;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "card slotCard";
		button.dataset.cardId = cardId;
		button.style.width = "63px";
		button.style.height = "88px";
		button.style.cursor = "default";
		const image = document.createElement("img");
		image.className = "slotCardImg";
		setThumbnailSource(image, hideFace ? cardBackAssetForSide(activePileSide) : (card?.img || CARD_BACK_ASSET));
		image.alt = hideFace ? "Carta virada" : (card?.name || cardId);
		button.appendChild(image);
		button.onmouseenter = () => {
			if (hideFace) return;
			setHoveredInspector({ cardId, side: activePileSide, lane: activePileWhich });
		};
		button.onmouseleave = () => setHoveredInspector(null);
		if (!hideFace) bindMobileCardInspect(button, { cardId, side: activePileSide, lane: activePileWhich });
		grid.appendChild(button);
	}
}

function renderVisiblePileSlot(slotId: string, countId: string, cards: string[], hideFace: boolean): void {
	const slotEl = document.getElementById(slotId);
	const countEl = document.getElementById(countId);
	if (countEl) countEl.textContent = String(cards.length);
	if (!slotEl) return;
	const side: BattleSide = slotId.startsWith("you") ? "you" : "ai";
	const topCardId = String(cards[cards.length - 1] || "").trim();
	const topCard = resolveCard(topCardId);
	const source = hideFace ? cardBackAssetForSide(side) : (topCard?.img || CARD_BACK_ASSET);
	const renderKey = JSON.stringify([Math.min(3, cards.length), topCardId, hideFace, source]);
	if (slotEl.dataset.pileRenderKey === renderKey) return;
	slotEl.dataset.pileRenderKey = renderKey;
	for (const old of Array.from(slotEl.querySelectorAll(":scope > .deckVisualCard"))) old.remove();
	if (!cards.length) return;
	for (let layer = 0; layer < Math.min(3, cards.length); layer += 1) {
		const cardEl = document.createElement("div");
		cardEl.className = "card slotCard deckVisualCard";
		cardEl.dataset.cardId = topCardId;
		cardEl.style.width = "100%";
		cardEl.style.height = "100%";
		cardEl.style.margin = "0";
		cardEl.style.position = "absolute";
		cardEl.style.left = `${layer * 2}px`;
		cardEl.style.top = `${layer * 2}px`;
		cardEl.style.zIndex = String(10 + layer);
		const image = document.createElement("img");
		image.className = "slotCardImg";
		setThumbnailSource(image, source);
		image.alt = hideFace ? "Carta virada" : (topCard?.name || topCardId || "Carta");
		cardEl.appendChild(image);
		if (layer === Math.min(3, cards.length) - 1 && !hideFace) {
			const lane: InspectorLane = slotId.includes("grave") ? "grave" : (slotId.includes("ban") ? "banished" : "deck");
			cardEl.onmouseenter = () => setHoveredInspector({ cardId: topCardId, side, lane });
			cardEl.onmouseleave = () => setHoveredInspector(null);
			bindMobileCardInspect(cardEl, { cardId: topCardId, side, lane });
		}
		slotEl.appendChild(cardEl);
	}
}

function showPile(side: BattleSide, which: "deck" | "grave" | "banished"): void {
	activePileSide = side;
	activePileWhich = which;
	const modal = document.getElementById("pileModal") as HTMLElement | null;
	if (!modal) return;
	modal.style.display = "flex";
	renderPileModal();
}

function hidePile(): void {
	const modal = document.getElementById("pileModal") as HTMLElement | null;
	if (!modal) return;
	modal.style.display = "none";
}

function bindPileSlots(): void {
	for (const side of ["you", "ai"] as const) {
		const deckSlot = document.getElementById(`${side}-deck`);
		const graveSlot = document.getElementById(`${side}-grave`);
		const banSlot = document.getElementById(`${side}-banished`) || document.getElementById(`${side}-ban`);
		if (deckSlot) deckSlot.onclick = () => showPile(side, "deck");
		if (graveSlot) graveSlot.onclick = () => showPile(side, "grave");
		if (banSlot) banSlot.onclick = () => showPile(side, "banished");
	}
}

function clearChoiceBoardHighlights() {
	for (const element of activeChoiceHighlightedElements) {
		element.classList.remove("choiceBoardHighlight");
		element.removeAttribute("data-choice-kind");
	}
	activeChoiceHighlightedElements = [];
}

function resolveChoiceHighlightElement(option: any): HTMLElement | null {
	const serverSide = String(option?.side || "") as "p1" | "p2";
	const side = sideFromServerSlot(serverSide);
	const lane = String(option?.lane || "").toLowerCase();
	const pos = Number(option?.pos);
	if (!side) return null;
	let targetId: string;
	if ((lane === "field" || lane === "ally") && Number.isInteger(pos) && pos >= 0) {
		targetId = `${side}-ally-${pos}`;
	} else if (lane === "support" && Number.isInteger(pos) && pos >= 0) {
		targetId = `${side}-support-${pos}`;
	} else if (lane === "leader") {
		targetId = `${side}-leader`;
	} else if (lane === "env") {
		const leaderId = side === "you" ? currentMyLeader : currentEnemyLeader;
		const isLeader = !!option?.cardId && String(option.cardId) === leaderId;
		targetId = `${side}-${isLeader ? "leader" : "env"}`;
	} else {
		return null;
	}
	const element = document.getElementById(targetId);
	const cardId = String(option?.cardId || "");
	if (cardId && element?.querySelector<HTMLElement>(":scope > [data-card-id]")?.dataset.cardId !== cardId) return null;
	return element;
}

function describeEquipmentChoice(option: { side?: string; lane?: string; pos?: number; cardId?: string }): string {
	const side = sideFromServerSlot(String(option.side || "") as "p1" | "p2");
	const pos = option.pos;
	if (!side || option.lane !== "support" || !Number.isInteger(pos) || pos == null || pos < 0 || pos >= 5) return "";
	const cardId = getSupportArrayForSide(side)[pos];
	if (!cardId || (option.cardId && option.cardId !== cardId) || getCardKind(cardId) !== "equip") return "";
	const target = getSupportAttachArrayForSide(side)[pos];
	const owner = side === "you" ? "Seu" : "Oponente";
	if (target === -1) {
		const leader = side === "you" ? currentMyLeader : currentEnemyLeader;
		return leader ? `Acoplado a: ${resolveCard(leader)?.name || leader} (${owner}, Escolhido)` : "";
	}
	if (!Number.isInteger(target) || target < 0 || target >= 5) return "";
	const carrier = (side === "you" ? currentMyField : currentEnemyField)[target];
	return carrier ? `Acoplado a: ${resolveCard(carrier)?.name || carrier} (${owner}, posição ${target + 1})` : "";
}

function resolveEquipmentChoiceCarrier(option: Parameters<typeof describeEquipmentChoice>[0]): HTMLElement | null {
	if (!describeEquipmentChoice(option)) return null;
	const side = sideFromServerSlot(String(option.side || "") as "p1" | "p2");
	if (!side || option.pos == null) return null;
	const target = getSupportAttachArrayForSide(side)[option.pos];
	return document.getElementById(target === -1 ? `${side}-leader` : `${side}-ally-${target}`);
}

function applyChoiceBoardHighlights(payload: any) {
	clearChoiceBoardHighlights();
	const seen = new Set<HTMLElement>();
	for (const option of Array.isArray(payload?.options) ? payload.options : []) {
		if (option?.disabled) continue;
		const element = resolveChoiceHighlightElement(option);
		if (!element || seen.has(element)) continue;
		seen.add(element);
		element.classList.add("choiceBoardHighlight");
		element.setAttribute("data-choice-kind", getFieldChoiceKind(payload));
		activeChoiceHighlightedElements.push(element);
	}
}

function hideChoiceRestoreDock() {
	const dock = document.getElementById("cardChoiceRestoreDock") as HTMLElement | null;
	if (dock) dock.style.display = "none";
}

function showChoiceRestoreDock() {
	const dock = document.getElementById("cardChoiceRestoreDock") as HTMLElement | null;
	const title = document.getElementById("cardChoiceRestoreTitle");
	if (!dock || !activeChoiceId) return;
	if (title) title.textContent = activeChoiceTitleText || "Escolha pendente";
	dock.style.display = "block";
}

function minimizeCardChoiceModal() {
	modalEquipmentPreview?.reset();
	const modal = document.getElementById("cardChoiceModal") as HTMLElement | null;
	if (!modal || !activeChoiceId) return;
	activeChoiceIsMinimized = true;
	modal.style.display = "none";
	showChoiceRestoreDock();
}

function restoreCardChoiceModal() {
	const modal = document.getElementById("cardChoiceModal") as HTMLElement | null;
	if (!modal || !activeChoiceId) return;
	activeChoiceIsMinimized = false;
	hideChoiceRestoreDock();
	modal.style.display = "flex";
}

function hideCardChoiceModal(sendCancel: boolean = true) {
	modalEquipmentPreview?.reset();
	modalEquipmentTargets.clear();
	const modal = document.getElementById("cardChoiceModal") as HTMLElement | null;
	if (!modal) return;
	modal.style.display = "none";
	fieldChoices.hide();
	pendingFieldChoicePayload = null;
	activeChoiceIsMinimized = false;
	hideChoiceRestoreDock();
	clearChoiceBoardHighlights();
	if (activeChoiceTimer) {
		window.clearInterval(activeChoiceTimer);
		activeChoiceTimer = null;
	}
	const countdown = document.getElementById("cardChoiceCountdown") as HTMLElement | null;
	if (countdown) {
		countdown.style.display = "none";
		countdown.classList.remove("is-danger");
	}
	const restoreCountdown = document.getElementById("cardChoiceRestoreCountdown") as HTMLElement | null;
	if (restoreCountdown) {
		restoreCountdown.classList.remove("is-danger");
	}
	const grid = document.getElementById("cardChoiceGrid");
	if (grid) grid.innerHTML = "";
	if (sendCancel && room && activeChoiceId) {
		room.send("effect_choice_submit", { choiceId: activeChoiceId, optionId: null });
	}
	activeChoiceId = null;
}

function startCountdown(containerId: string, valueId: string, timeoutMs: number, store: "choice" | "waiting") {
	const container = document.getElementById(containerId) as HTMLElement | null;
	const valueEl = document.getElementById(valueId) as HTMLElement | null;
	if (!container || !valueEl || timeoutMs <= 0) return;
	container.style.display = "block";
	const restoreContainer = store === "choice" ? document.getElementById("cardChoiceRestoreCountdown") as HTMLElement | null : null;
	const restoreValueEl = store === "choice" ? document.getElementById("cardChoiceRestoreCountdownValue") as HTMLElement | null : null;
	const endAt = Date.now() + timeoutMs;
	const render = () => {
		const remainingMs = Math.max(0, endAt - Date.now());
		const remaining = Math.max(0, Math.ceil(remainingMs / 1000));
		valueEl.textContent = String(remaining);
		container.classList.toggle("is-danger", remaining <= 10);
		if (restoreContainer && restoreValueEl) {
			restoreValueEl.textContent = String(remaining);
			restoreContainer.classList.toggle("is-danger", remaining <= 10);
		}
		if (store === "choice") {
			const fieldCountdown = document.getElementById("fieldChoiceCountdown");
			const fieldValue = document.getElementById("fieldChoiceCountdownValue");
			if (fieldCountdown && fieldValue && fieldChoices.active) {
				fieldCountdown.style.display = "block";
				fieldValue.textContent = String(remaining);
				fieldCountdown.classList.toggle("is-danger", remaining <= 10);
			}
		}
		if (remainingMs <= 0) {
			if (store === "choice") pendingFieldChoicePayload = null;
			if (store === "choice" && fieldChoices.active) {
				hideCardChoiceModal(false);
				return;
			}
			if (store === "choice" && activeChoiceTimer) {
				window.clearInterval(activeChoiceTimer);
				activeChoiceTimer = null;
			}
			if (store === "waiting" && activeWaitingTimer) {
				window.clearInterval(activeWaitingTimer);
				activeWaitingTimer = null;
			}
		}
	};
	render();
	const intervalId = window.setInterval(render, 250);
	if (store === "choice") {
		if (activeChoiceTimer) window.clearInterval(activeChoiceTimer);
		activeChoiceTimer = intervalId;
	} else {
		if (activeWaitingTimer) window.clearInterval(activeWaitingTimer);
		activeWaitingTimer = intervalId;
	}
}

function showChoiceWaitingModal(payload: any) {
	const modal = document.getElementById("choiceWaitingModal") as HTMLElement | null;
	const title = document.getElementById("choiceWaitingTitle");
	const text = document.getElementById("choiceWaitingText");
	if (!modal || !title || !text) return;
	title.textContent = "Seu oponente está escolhendo";
	const shouldReveal = (typeof isSpectator !== "undefined" && isSpectator) || payload?.reveal === true;
	text.textContent = shouldReveal
		? String(payload?.title || "Aguarde a decisão para a partida continuar.")
		: "Aguarde a decisão para a partida continuar.";
	modal.style.display = "flex";
	startCountdown("choiceWaitingCountdown", "choiceWaitingCountdownValue", Number(payload?.timeoutMs || 0), "waiting");
}

function createChoiceDuelPanel(payload: any): HTMLElement | null {
	const attackerId = String(payload?.attackerId || "").trim();
	const targetCardId = String(payload?.targetCardId || "").trim();
	const attackerName = String(payload?.attackerName || attackerId || "Atacante").trim();
	const targetName = String(payload?.targetName || targetCardId || "Alvo").trim();
	const attackerAttack = Number(payload?.attackerAttack);
	const targetResistance = Number(payload?.targetResistance);
	const targetHp = Number(payload?.targetHp);
	const targetMaxHp = Number(payload?.targetMaxHp);
	if (!attackerId && !targetCardId) return null;

	const panel = document.createElement("div");
	panel.className = "choiceDuelPanel";

	const title = document.createElement("div");
	title.textContent = "Combate Atual";
	title.className = "choiceContextTitle";
	panel.appendChild(title);

	const row = document.createElement("div");
	row.className = "choiceDuelRow";

	const buildMini = (cardId: string, name: string, tone: "atk" | "def") => {
		const wrap = document.createElement("div");
		wrap.className = `choiceDuelUnit choiceDuelUnit--${tone}`;
		const role = document.createElement("div");
		role.textContent = tone === "atk" ? "Atacante" : "Alvo original";
		role.className = "choiceDuelRole";
		wrap.appendChild(role);
		const card = resolveCard(cardId);
		const thumb = document.createElement("img");
		thumb.className = "choiceDuelImage";
		setThumbnailSource(thumb, card?.img || CARD_BACK_ASSET);
		thumb.alt = name || cardId || (tone === "atk" ? "Atacante" : "Alvo");
		const label = document.createElement("div");
		label.className = "choiceDuelName";
		label.textContent = name || cardId || (tone === "atk" ? "Atacante" : "Alvo");
		wrap.appendChild(thumb);
		wrap.appendChild(label);
		return wrap;
	};

	row.appendChild(buildMini(attackerId, attackerName, "atk"));
	const versus = document.createElement("div");
	versus.textContent = "→";
	versus.className = "choiceDuelArrow";
	versus.setAttribute("aria-label", "ataca");
	row.appendChild(versus);
	row.appendChild(buildMini(targetCardId, targetName, "def"));

	panel.appendChild(row);

	const hasRiskLine = Number.isFinite(attackerAttack) || Number.isFinite(targetResistance);
	const hasHpLine = Number.isFinite(targetHp) || Number.isFinite(targetMaxHp);
	if (hasRiskLine || hasHpLine) {
		const stats = document.createElement("div");
		stats.className = "choiceDuelStats";
		if (hasRiskLine) {
			const risk = document.createElement("div");
			risk.className = "choiceStat";
			risk.textContent = `ATK ${Number.isFinite(attackerAttack) ? attackerAttack : "?"} x RES ${Number.isFinite(targetResistance) ? targetResistance : "?"}`;
			stats.appendChild(risk);
		}
		if (hasHpLine) {
			const hp = document.createElement("div");
			hp.className = "choiceStat";
			hp.textContent = `Vida alvo ${Number.isFinite(targetHp) ? targetHp : "?"}/${Number.isFinite(targetMaxHp) ? targetMaxHp : "?"}`;
			stats.appendChild(hp);
		}
		panel.appendChild(stats);
	}

	return panel;
}

function createCounteredCardPanel(payload: any): HTMLElement | null {
	const cardId = String(payload?.activatedCardId || "").trim();
	if (!cardId) return null;
	const card = resolveCard(cardId);
	const panel = document.createElement("div");
	panel.className = "choiceCounteredPanel";

	const image = document.createElement("img");
	setThumbnailSource(image, card?.img || CARD_BACK_ASSET);
	image.alt = card?.name || cardId;
	panel.appendChild(image);

	const copy = document.createElement("div");
	copy.className = "choiceOptionText";
	const label = document.createElement("div");
	label.textContent = "Carta a responder";
	label.className = "choiceContextTitle";
	const name = document.createElement("div");
	name.textContent = card?.name || cardId;
	name.className = "choiceCounteredName";
	const description = document.createElement("div");
	description.textContent = String(card?.text || card?.description || card?.descricao || "Anule esta magia ou truque antes que o efeito seja resolvido.");
	copy.append(label, name, description);
	panel.appendChild(copy);
	return panel;
}

function hideChoiceWaitingModal() {
	const modal = document.getElementById("choiceWaitingModal") as HTMLElement | null;
	if (modal) modal.style.display = "none";
	if (activeWaitingTimer) {
		window.clearInterval(activeWaitingTimer);
		activeWaitingTimer = null;
	}
	const countdown = document.getElementById("choiceWaitingCountdown") as HTMLElement | null;
	if (countdown) {
		countdown.style.display = "none";
		countdown.classList.remove("is-danger");
	}
}

function refreshFieldChoice() {
	if (pendingFieldChoicePayload && activeChoiceId
		&& canChooseOnField(pendingFieldChoicePayload.options, resolveChoiceHighlightElement)) {
		clearChoiceBoardHighlights();
		fieldChoices.show(pendingFieldChoicePayload);
		pendingFieldChoicePayload = null;
		activeChoiceIsMinimized = false;
		hideChoiceRestoreDock();
		const modal = document.getElementById("cardChoiceModal");
		if (modal) modal.style.display = "none";
		document.getElementById("cardChoiceGrid")?.replaceChildren();
	}
	fieldChoices.refresh();
}

function showEffectChoiceModal(payload: any) {
	modalEquipmentPreview?.reset();
	modalEquipmentTargets.clear();
	const modal = document.getElementById("cardChoiceModal") as HTMLElement | null;
	const title = document.getElementById("cardChoiceTitle");
	const grid = document.getElementById("cardChoiceGrid") as HTMLElement | null;
	if (!modal || !title || !grid) return;
	const options = Array.isArray(payload?.options) ? payload.options : [];
	fieldChoices.hide();
	pendingFieldChoicePayload = null;
	modal.setAttribute("aria-modal", "true");
	const denseChoiceCards = options.length >= 12;
	modal.classList.toggle("choiceSheetModal--collection", options.length > 6);
	activeChoiceId = String(payload?.choiceId || "");
	activeChoiceTitleText = String(payload?.title || "Escolha pendente");
	title.textContent = activeChoiceTitleText;
	activeChoiceIsMinimized = false;
	hideChoiceRestoreDock();
	hideChoiceWaitingModal();
	applyChoiceBoardHighlights(payload);
	grid.innerHTML = "";
	grid.style.display = "block";
	const hasCombatContext = !!(payload?.attackerId || payload?.targetCardId);
	if (!hasCombatContext && fieldChoices.show({ ...payload, options })) {
		modal.style.display = "none";
		startCountdown("cardChoiceCountdown", "cardChoiceCountdownValue", Number(payload?.timeoutMs || 0), "choice");
		return;
	}
	if (!hasCombatContext) pendingFieldChoicePayload = { ...payload, options };

	const layout = document.createElement("div");
	layout.className = "effectChoiceLayout";

	const choicesWrap = document.createElement("div");
	choicesWrap.className = "effectChoiceOptions";

	const previewWrap = document.createElement("details");
	previewWrap.className = "choicePreview";
	const previewToggle = document.createElement("summary");
	previewToggle.textContent = "Consultar carta e detalhes";
	previewWrap.appendChild(previewToggle);
	const previewImg = document.createElement("img");
	previewImg.className = "choicePreviewImage";
	previewImg.src = asAssetPath(CARD_BACK_ASSET);
	previewImg.alt = "Prévia";
	const previewMeta = document.createElement("div");
	previewMeta.className = "choicePreviewMeta";
	previewMeta.textContent = "Passe o mouse ou use o foco em uma opção. No celular, segure a carta para consultar.";
	const attackerSummary = buildChoiceAttackerSummary(payload);
	if (attackerSummary && !hasCombatContext) {
		const infoBox = document.createElement("div");
		infoBox.style.padding = "10px 12px";
		infoBox.style.border = "1px solid rgba(255,255,255,.14)";
		infoBox.style.borderRadius = "10px";
		infoBox.style.background = "rgba(255,255,255,.04)";
		infoBox.style.fontSize = "13px";
		infoBox.style.lineHeight = "1.35";
		infoBox.style.whiteSpace = "pre-line";
		infoBox.textContent = attackerSummary;
		choicesWrap.appendChild(infoBox);
	}
	const duelPanel = createChoiceDuelPanel(payload);
	if (duelPanel) choicesWrap.appendChild(duelPanel);
	const counteredCardPanel = createCounteredCardPanel(payload);
	if (counteredCardPanel) choicesWrap.appendChild(counteredCardPanel);
	const timeoutMs = Number(payload?.timeoutMs || 0);
	const timeoutInfo = document.createElement("div");
	if (timeoutMs > 0) {
		timeoutInfo.className = "choiceTimeoutNote";
		timeoutInfo.textContent = "Ao fim do prazo, o jogo escolhe aleatoriamente.";
	}
	startCountdown("cardChoiceCountdown", "cardChoiceCountdownValue", timeoutMs, "choice");
	previewWrap.append(previewImg, previewMeta);
	let hasPreviewCard = false;

	const isMultiSelect = payload?.multiSelect === true;
	const selectedOptionIds = new Set<string>();
	const minSelections = Math.max(0, Number(payload?.minSelections || 0));
	const rawMaxSelections = Number(payload?.maxSelections || 0);
	const hasMaxSelections = Number.isFinite(rawMaxSelections) && rawMaxSelections > 0;
	let submitButton: HTMLButtonElement | null = null;
	const updateSubmitState = () => {
		if (!submitButton) return;
		const count = selectedOptionIds.size;
		submitButton.disabled = count < minSelections;
		submitButton.textContent = `${String(payload?.submitLabel || "Confirmar")} (${count})`;
	};
	if (isMultiSelect) {
		submitButton = document.createElement("button");
		submitButton.type = "button";
		submitButton.className = "btn primary choiceSubmit";
		submitButton.onclick = () => {
			if (!room || !activeChoiceId) return;
			room.send("effect_choice_submit", { choiceId: activeChoiceId, optionId: Array.from(selectedOptionIds).join("|") });
			hideCardChoiceModal(false);
		};
		updateSubmitState();
	}
	const hasSide = options.some((option: any) => option?.side != null);
	const sideGroups = hasSide
		? [
			{ key: "you", label: "Seu", options: options.filter((o: any) => sideFromServerSlot(String(o?.side || "") as "p1" | "p2") === "you") },
			{ key: "ai", label: "Oponente", options: options.filter((o: any) => sideFromServerSlot(String(o?.side || "") as "p1" | "p2") === "ai") },
			{ key: "other", label: "Outros", options: options.filter((o: any) => !["you", "ai"].includes(String(sideFromServerSlot(String(o?.side || "") as "p1" | "p2") || ""))) }
		]
		: [{ key: "all", label: "Opções", options }];

	for (const group of sideGroups) {
		if (!group.options.length) continue;
		const groupTitle = document.createElement("div");
		groupTitle.className = "choiceGroupTitle";
		groupTitle.textContent = group.label;
		groupTitle.style.fontSize = "12px";
		groupTitle.style.fontWeight = "700";
		groupTitle.style.opacity = "0.9";
		choicesWrap.appendChild(groupTitle);

		const groupGrid = document.createElement("div");
		groupGrid.className = denseChoiceCards ? "choiceOptionsGrid choiceOptionsGrid--dense" : "choiceOptionsGrid";

		for (const option of group.options) {
		const negative = isNegativeChoiceOption(option);
		const isAction = hasCombatContext || !!payload?.activatedCardId || negative || (!option?.lane && !option?.cardId);
		const item = document.createElement("div");
		item.className = isAction ? "choiceOption choiceOption--action" : "choiceOption";
		const button = document.createElement("button");
		button.type = "button";
		button.className = isAction ? "choiceAction" : "card slotCard choiceCard";
		button.classList.toggle("choiceAction--secondary", negative);
		const disabled = !!option?.disabled;
		button.style.cursor = disabled ? "not-allowed" : "pointer";
		if (disabled) button.style.opacity = "0.45";
		button.disabled = disabled;
		if (disabled) button.style.pointerEvents = "none";
		const visual = getChoiceOptionVisual(option, payload);
		const cardId = visual.cardId || String(option?.cardId || option?.label || "");
		if (cardId) button.dataset.cardId = cardId;
		const card = resolveCard(cardId);
		const equipmentContext = describeEquipmentChoice(option);
		if (equipmentContext) modalEquipmentTargets.set(button, option);
		button.classList.toggle("choiceCardMuted", visual.muted);
		if (!negative && card?.img) {
			const image = document.createElement("img");
			image.className = isAction ? "choiceActionImage" : "slotCardImg";
			setThumbnailSource(image, card.img);
			image.alt = card.name || cardId;
			button.appendChild(image);
		} else if (!isAction) {
			const fallback = document.createElement("div");
			fallback.className = "slotCardFallback";
			fallback.textContent = String(option?.label || "Escolher");
			button.appendChild(fallback);
		}
		button.title = disabled
			? String(option?.disabledReason || option?.label || "Indisponível")
			: [String(option?.label || cardId || "Escolher"), equipmentContext].filter(Boolean).join(". ");
		button.setAttribute("aria-label", button.title);
		const updatePreview = () => {
			if (!cardId) return;
			setThumbnailSource(previewImg, card?.img || CARD_BACK_ASSET);
			previewImg.alt = card?.name || cardId;
			previewImg.style.filter = visual.muted ? "grayscale(1) saturate(0.15) contrast(1.05) brightness(0.92)" : "none";
			previewMeta.textContent = [equipmentContext, String(option?.description || option?.label || "").trim(), cardPreviewDetails(cardId, card, false, false)].filter(Boolean).join("\n\n");
		};
		if (!hasPreviewCard && !negative && card?.img) {
			updatePreview();
			hasPreviewCard = true;
		}
		const inspectOption = () => {
			updatePreview();
			if (cardId) setInspector(cardId);
		};
		button.onmouseenter = inspectOption;
		button.onfocus = inspectOption;
		if (cardId && !negative) bindMobileCardInspect(item, cardId);
		button.onclick = () => {
			if (disabled) return;
			if (!room || !activeChoiceId) return;
			if (isMultiSelect) {
				const currentId = String(option?.id || "");
				if (!currentId) return;
				if (selectedOptionIds.has(currentId)) selectedOptionIds.delete(currentId);
				else {
					if (hasMaxSelections && selectedOptionIds.size >= rawMaxSelections) return;
					selectedOptionIds.add(currentId);
				}
				const selected = selectedOptionIds.has(currentId);
				button.classList.toggle("selected", selected);
				button.setAttribute("aria-pressed", String(selected));
				updateSubmitState();
				return;
			}
			room.send("effect_choice_submit", { choiceId: activeChoiceId, optionId: String(option?.id || "") });
			hideCardChoiceModal(false);
		};
		if (isMultiSelect) button.setAttribute("aria-pressed", "false");
		item.appendChild(button);
		const optionText = document.createElement("div");
		optionText.className = "choiceOptionText";
		const optionLabel = document.createElement("strong");
		optionLabel.textContent = String(option?.label || card?.name || "Escolher");
		optionText.appendChild(optionLabel);
		if (equipmentContext) {
			const carrier = document.createElement("span");
			carrier.className = "choiceEquipmentCarrier";
			carrier.textContent = equipmentContext;
			optionText.appendChild(carrier);
		}
		const description = String(option?.description || "").trim();
		if (description) {
			const detail = document.createElement("span");
			detail.textContent = description;
			optionText.appendChild(detail);
		} else if (hasCombatContext && String(option?.id || "").startsWith("block-")) {
			const detail = document.createElement("span");
			detail.textContent = negative ? "Manter o ataque no alvo original." : "Recebe o ataque no lugar do alvo original e fica exaurido.";
			optionText.appendChild(detail);
		}
		if (isAction) button.appendChild(optionText);
		else item.appendChild(optionText);
		groupGrid.appendChild(item);
		}
		choicesWrap.appendChild(groupGrid);
	}

	layout.appendChild(choicesWrap);
	if (timeoutMs > 0) layout.appendChild(timeoutInfo);
	if (hasPreviewCard) layout.appendChild(previewWrap);
	if (submitButton) layout.appendChild(submitButton);
	grid.appendChild(layout);
	modal.style.display = "flex";
}

function renderDeckSlot(slotId: "you-deck" | "ai-deck", countId: "youDeckCount" | "aiDeckCount", total: number) {
	const slotEl = document.getElementById(slotId);
	const countEl = document.getElementById(countId);
	if (countEl) countEl.textContent = String(Math.max(0, Number(total || 0)));
	if (!slotEl) return;
	if (Number(total || 0) <= 0) {
		for (const old of Array.from(slotEl.querySelectorAll(":scope > .deckVisualCard"))) old.remove();
		return;
	}
	const side: BattleSide = slotId === "you-deck" ? "you" : "ai";
	const existingImage = slotEl.querySelector<HTMLImageElement>(":scope > .deckVisualCard .slotCardImg");
	if (existingImage) {
		setThumbnailSource(existingImage, cardBackAssetForSide(side));
		return;
	}
	const back = document.createElement("div");
	back.className = "card slotCard slotCardBack deckVisualCard";
	back.style.width = "100%";
	back.style.height = "100%";
	back.style.margin = "0";
	const image = document.createElement("img");
	image.className = "slotCardImg";
	setThumbnailSource(image, cardBackAssetForSide(side));
	image.alt = "Baralho";
	back.appendChild(image);
	slotEl.appendChild(back);
}

function renderPileCounts(prefix: "you" | "ai", data: any) {
	const graveCards = asStringArray(data?.grave);
	const banCards = asStringArray((data as any)?.banished || (data as any)?.ban);
	const deckCards = asStringArray(data?.deck);
	const previousGrave = prefix === "you" ? currentMyGrave : currentEnemyGrave;
	const previousBanished = prefix === "you" ? currentMyBanished : currentEnemyBanished;
	const graveCount = graveCards.length;
	const banCount = banCards.length;
	const deckCount = deckCards.length;
	const graveEl = document.getElementById(`${prefix}GraveCount`);
	const banEl = document.getElementById(`${prefix}BanCount`);
	if (graveEl) graveEl.textContent = String(Math.max(0, graveCount));
	if (banEl) banEl.textContent = String(Math.max(0, banCount));
	renderDeckSlot(prefix === "you" ? "you-deck" : "ai-deck", prefix === "you" ? "youDeckCount" : "aiDeckCount", deckCount);
	renderVisiblePileSlot(`${prefix}-grave`, `${prefix}GraveCount`, graveCards, false);
	renderVisiblePileSlot(`${prefix}-banished`, `${prefix}BanCount`, banCards, false);
	animatePileEntryIfNeeded(`${prefix}-grave`, previousGrave, graveCards);
	animatePileEntryIfNeeded(`${prefix}-banished`, previousBanished, banCards);
}

function getFirstEmptyFieldPos(field: string[]): number {
	for (let index = 0; index < 5; index += 1) {
		if (!field[index]) return index;
	}
	return -1;
}

function tryPlayCard(cardId: string, targetPos?: number): void {
	if (fieldChoices.active) return;
	if (!room || !isMyTurn || currentPhase !== "PREP") return;
	if (!cardId) return;
	const cardKind = getCardKind(cardId);
	const lane = laneForCard(cardId);
	if (lane === "env" || cardKind === "spell") {
		room.send("play_card", { cardId, cardKind });
		return;
	}
	const laneState = lane === "field" ? currentMyField : currentMySupport;
	if (typeof targetPos === "number") {
		room.send("play_card", { cardId, targetPos, cardKind });
		return;
	}
	const firstEmpty = getFirstEmptyFieldPos(laneState);
	if (firstEmpty >= 0) room.send("play_card", { cardId, targetPos: firstEmpty, cardKind });
	else if (lane === "field") room.send("play_card", { cardId, cardKind });
}

function renderEnvSlot(slotId: "you-env" | "ai-env", envCardId: string | null, allowDrop: boolean): void {
	const slotEl = document.getElementById(slotId);
	if (!slotEl) return;
	const side: BattleSide = slotId === "you-env" ? "you" : "ai";
	const cardId = String(envCardId || "").trim();
	const cardEl = syncBoardCard(slotEl, cardId, { cardId, side, lane: "env" });
	slotEl.classList.remove("dropTarget");
	slotEl.ondragenter = null;
	slotEl.ondragover = null;
	slotEl.ondragleave = null;
	slotEl.ondrop = null;
	if (allowDrop) {
		slotEl.ondragenter = (event) => {
			event.preventDefault();
			if (!isMyTurn || currentPhase !== "PREP") return;
			const draggedCardId = event.dataTransfer?.getData("text/plain") || selectedHandCardId || "";
			if (!draggedCardId || laneForCard(draggedCardId) !== "env") return;
			slotEl.classList.add("dropTarget");
		};
		slotEl.ondragover = (event) => {
			event.preventDefault();
			if (!isMyTurn || currentPhase !== "PREP") return;
			const draggedCardId = event.dataTransfer?.getData("text/plain") || selectedHandCardId || "";
			if (!draggedCardId || laneForCard(draggedCardId) !== "env") return;
			slotEl.classList.add("dropTarget");
		};
		slotEl.ondragleave = () => slotEl.classList.remove("dropTarget");
		slotEl.ondrop = (event) => {
			event.preventDefault();
			slotEl.classList.remove("dropTarget");
			if (!isMyTurn || currentPhase !== "PREP") return;
			const draggedCardId = event.dataTransfer?.getData("text/plain") || selectedHandCardId || "";
			if (!draggedCardId || laneForCard(draggedCardId) !== "env") return;
			selectedHandCardId = draggedCardId;
			if (view.selectedCardEl) view.selectedCardEl.textContent = selectedHandCardId;
			tryPlayCard(draggedCardId);
		};
	}
	if (!cardEl) return;
	slotEl.onmousemove = () => setHoveredInspector({ cardId, side, lane: "env" });
	slotEl.onmouseleave = () => setHoveredInspector(null);
	slotEl.onclick = () => {
		const target = { cardId, side, lane: "env" } as const;
		setInspector(target);
	};
}

function canHighlightHandCard(cardId: string): boolean {
	if (isSpectator || isMatchFinished || !isMyTurn || currentPhase !== "PREP") return false;
	const card = resolveCard(cardId);
	if (!card) return false;
	const kind = getCardKind(cardId);
	if (kind === "truque") return false;
	if (kind === "spell" && (card.effect === "bem_treinado" || card.effect === "freeser")) return false;
	const rawCost = Number(card.cost);
	const cost = Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : 1;
	if (!(currentMyFragments >= cost)) return false;
	if (kind === "ally" && getFirstEmptyFieldPos(currentMyField) < 0
		&& !currentMyField.some((id, index) => !!id && !summonedBySide.you.has(index))) return false;
	if (kind === "equip" && (getFirstEmptyFieldPos(currentMySupport) < 0
		|| (!currentMyLeader && !currentMyField.some(Boolean)))) return false;
	if (card.effect === "destroy_env" && !currentMyEnv && !currentEnemyEnv) return false;
	if (card.effect === "destroy_equip"
		&& ![...currentMySupport, ...currentEnemySupport].some(id => !!id && getCardKind(id) === "equip")) return false;
	if (card.effect === "destroy_enemy_ally" && !currentEnemyField.some(Boolean)) return false;
	return true;
}

function renderSideHand(containerId: "youHand" | "aiHand", cards: string[], selectable: boolean): void {
	const container = document.getElementById(containerId);
	if (!container) return;
	const previousCards = previousHandCards[containerId] || [];
	if (containerId === "aiHand") {
		const count = document.getElementById("enemyHandCount");
		if (count) count.textContent = `${cards.length} ${cards.length === 1 ? "carta" : "cartas"}`;
	}
	if (!cards.length) {
		previousHandCards[containerId] = [];
		if (container.querySelector(".handCard") || !container.children.length) {
			container.innerHTML = `<div style="opacity:.7;font-size:12px;padding:4px">—</div>`;
		}
		queueHandStackLayout(containerId);
		return;
	}
	const available = new Map<string, HTMLElement[]>();
	for (const card of Array.from(container.querySelectorAll<HTMLElement>(":scope > .handCard"))) {
		if (card.classList.contains("slotCardBack") === selectable) continue;
		const key = card.dataset.cardId || "";
		const copies = available.get(key) || [];
		copies.push(card);
		available.set(key, copies);
	}
	const nextCards: HTMLElement[] = [];
	const newEntryFlags = selectable
		? getNewHandEntryFlags(cards, previousCards)
		: cards.map((_, index) => index >= previousCards.length);
	let renderedIndex = 0;
	for (const cardId of cards) {
		if (selectable) {
			const selected = cardId === selectedHandCardId;
			const onClick = () => {
					setInspector({ cardId, side: "you", lane: "hand" });
					selectedHandCardId = cardId;
					if (view.selectedCardEl) view.selectedCardEl.textContent = selectedHandCardId;
					if (room && isMyTurn && currentPhase === "PREP") {
						tryPlayCard(cardId);
						return;
					}
					renderSideHand("youHand", cards, true);
				};
			const cardEl = available.get(cardId)?.shift()
				|| buildHandCard(cardId, selected, onClick, { cardId, side: "you", lane: "hand" });
			cardEl.onclick = onClick;
			cardEl.classList.toggle("is-selected", selected);
			cardEl.classList.toggle("is-playable", canHighlightHandCard(cardId));
			nextCards.push(cardEl);
			if (newEntryFlags[renderedIndex]) animateEl(cardEl, "anim-draw");
			renderedIndex += 1;
			continue;
		}
		const backSide: BattleSide = containerId === "youHand" ? "you" : "ai";
		const backCardEl = available.get(cardId)?.shift() || buildBackCard(backSide);
		backCardEl.dataset.cardId = cardId;
		const image = backCardEl.querySelector<HTMLImageElement>(".slotCardImg");
		if (image) setThumbnailSource(image, cardBackAssetForSide(backSide));
		nextCards.push(backCardEl);
		if (newEntryFlags[renderedIndex]) animateEl(backCardEl, "anim-draw");
		renderedIndex += 1;
	}
	reconcileChildren(container, nextCards);
	previousHandCards[containerId] = cards.slice();
	queueHandStackLayout(containerId);
}

function applyHandStackLayout(containerId: "youHand" | "aiHand"): void {
	const container = document.getElementById(containerId) as HTMLElement | null;
	if (!container) return;
	handStackLayoutFrames[containerId] = 0;
	if (containerId === "youHand") {
		layoutPlayerHand(container);
		return;
	}
	layoutOpponentHand(container);
}

const handStackLayoutFrames: Record<"youHand" | "aiHand", number> = { youHand: 0, aiHand: 0 };

function queueHandStackLayout(containerId: "youHand" | "aiHand"): void {
	if (handStackLayoutFrames[containerId]) return;
	handStackLayoutFrames[containerId] = requestAnimationFrame(() => applyHandStackLayout(containerId));
}

const playerHand = document.getElementById("youHand");
if (playerHand) {
	const observer = new ResizeObserver(() => queueHandStackLayout("youHand"));
	for (const element of [playerHand, document.getElementById("board"), document.querySelector(".boardWrap")]) {
		if (element) observer.observe(element);
	}
	const opponentHand = document.getElementById("aiHand");
	if (opponentHand) {
		const observer = new ResizeObserver(() => queueHandStackLayout("aiHand"));
		observer.observe(opponentHand);
	}
}

window.addEventListener("resize", () => {
	queueHandStackLayout("youHand");
	queueHandStackLayout("aiHand");
});

window.addEventListener("orientationchange", () => {
	queueHandStackLayout("youHand");
	queueHandStackLayout("aiHand");
});

function canActivateFieldEffect(index: number): boolean {
	return !isSpectator && !isMatchFinished && isMyTurn && currentPhase === "PREP"
		&& !fieldChoices.active && !activeChoiceId && !!currentMyField[index]
		&& fieldActivationReady.get(index) === currentMyField[index];
}

function requestFieldActivation(index: number): void {
	if (!room || !canActivateFieldEffect(index)) return;
	const cardId = currentMyField[index];
	fieldActivationReady.clear();
	renderMyField(currentMyField, currentMyFieldHp);
	room.send("activate_field_effect", { pos: index, cardId });
}

function renderLane(zoneId: "you-field" | "ai-field" | "you-support" | "ai-support", cards: string[], activeIndex: number | null, onClick?: (index: number) => void, hpValues?: number[]): void {
	const zone = document.getElementById(zoneId);
	if (!zone) return;
	const previousCards = previousLaneCards[zoneId] || [];
	const slots = Array.from(zone.children) as HTMLElement[];
	for (let index = 0; index < slots.length; index += 1) {
		const slotEl = slots[index];
		clearAttackTargetHover(slotEl);
		const incomingCardId = String(cards[index] || "");
		if (zoneId === "you-field") slotEl.id = `you-ally-${index}`;
		else if (zoneId === "ai-field") slotEl.id = `ai-ally-${index}`;
		else if (zoneId === "you-support") slotEl.id = `you-support-${index}`;
		else if (zoneId === "ai-support") slotEl.id = `ai-support-${index}`;
		const existingCard = slotEl.querySelector(":scope > .card") as HTMLElement | null;
		if (existingCard && previousCards[index] && previousCards[index] !== incomingCardId) {
			if (!consumeLanePileFlight(zoneId, previousCards[index])) spawnDeathGhost(slotEl, existingCard);
		}
		const side: BattleSide = zoneId.startsWith("you") ? "you" : "ai";
		const lane: InspectorLane = zoneId.endsWith("field") ? "field" : "support";
		const cardEl = syncBoardCard(slotEl, incomingCardId, { cardId: incomingCardId, side, lane, index });
		slotEl.classList.remove("clickable", "selected", "dropTarget", "combat-target");
		slotEl.onclick = null;
		slotEl.ondragenter = null;
		slotEl.ondragover = null;
		slotEl.ondragleave = null;
		slotEl.ondrop = null;
		if (zoneId === "you-field" || zoneId === "you-support") {
			const dropLane: "field" | "support" = zoneId === "you-field" ? "field" : "support";
			const acceptsDrop = (id: string) => laneForCard(id) === dropLane
				|| (dropLane === "field" && !cards[index] && resolveCard(id)?.effect === "ajuda_do_povo");
			slotEl.ondragenter = (event) => {
				event.preventDefault();
				if (!isMyTurn || currentPhase !== "PREP") return;
				const draggedCardId = event.dataTransfer?.getData("text/plain") || selectedHandCardId || "";
				if (!draggedCardId || !acceptsDrop(draggedCardId)) return;
				slotEl.classList.add("dropTarget");
			};
			slotEl.ondragover = (event) => {
				event.preventDefault();
				if (!isMyTurn || currentPhase !== "PREP") return;
				const draggedCardId = event.dataTransfer?.getData("text/plain") || selectedHandCardId || "";
				if (!draggedCardId || !acceptsDrop(draggedCardId)) return;
				slotEl.classList.add("dropTarget");
			};
			slotEl.ondragleave = () => slotEl.classList.remove("dropTarget");
			slotEl.ondrop = (event) => {
				event.preventDefault();
				slotEl.classList.remove("dropTarget");
				if (!isMyTurn || currentPhase !== "PREP") return;
				if (cards[index]) return;
				const draggedCardId = event.dataTransfer?.getData("text/plain") || selectedHandCardId || "";
				if (!draggedCardId) return;
				if (!acceptsDrop(draggedCardId)) return;
				selectedHandCardId = draggedCardId;
				if (view.selectedCardEl) view.selectedCardEl.textContent = selectedHandCardId;
				tryPlayCard(draggedCardId, index);
			};
		}
		const cardId = cards[index];
		if (!cardEl) {
			bindMobileCardInspect(slotEl, null);
			slotEl.onmousemove = null;
			slotEl.onmouseleave = null;
			continue;
		}
		bindMobileCardInspect(slotEl, { cardId, side, lane, index });
		cardEl.classList.toggle("tapped", lane === "field" && tappedBySide[side].has(index));
		cardEl.classList.toggle("can-attack", zoneId === "you-field" && canSelectCombatAttacker(index));
		const activationReady = zoneId === "you-field" && canActivateFieldEffect(index);
		cardEl.classList.toggle("can-activate", activationReady);
		cardEl.title = activationReady ? `${cardId}: ativar habilidade` : cardId;
		cardEl.setAttribute("aria-label", activationReady ? `${cardId}: ativar habilidade` : cardId);
		cardEl.classList.toggle("can-be-targeted", zoneId === "ai-field" && canSelectCombatTarget({ type: "ally", side: "ai", index }));
		const renderSide: BattleSide = side;
		cardEl.classList.toggle("just-untapped", lane === "field" && untapPulseBySide[renderSide] && justUntappedBySide[renderSide].has(index));
		cardEl.style.width = "100%";
		cardEl.style.height = "100%";
		cardEl.style.margin = "0";
		if (zoneId === "you-field" || zoneId === "ai-field") {
			const side = zoneId === "you-field" ? "you" : "ai";
			const maxHp = getDisplayedFieldMaxHp(side, index, cardId);
			const currentHp = Math.max(0, Number(hpValues?.[index] ?? maxHp));
			const attack = getFieldAttackValue(side, index, cardId);
			const resistance = getFieldResistanceValue(side, index, cardId);
			appendBloodTag(cardEl, getFieldBloodMarksForSide(side, index));
			appendVitalTag(cardEl, getFieldVitalMarksForSide(side, index));
			appendAllyStatsBar(cardEl, { hp: currentHp, maxHp, attack, resistance });
			appendEquipAttachTag(cardEl, zoneId === "you-field" ? "you" : "ai", index);
		}
		if (zoneId === "you-support" || zoneId === "ai-support") {
			if (String(resolveCard(cardId)?.effect || "") !== "draw_bonus") {
				appendSupportCounterTag(cardEl, getSupportCounterForSide(renderSide, index));
			}
		}
		slotEl.onmousemove = () => setHoveredInspector({ cardId, side, lane, index });
		slotEl.onmouseleave = () => setHoveredInspector(null);
		if (!previousCards[index] && cardId) animateEl(cardEl, "anim-play");
		if (activeIndex === index) slotEl.classList.add("selected");
		if (zoneId === "ai-field" && canSelectCombatTarget({ type: "ally", side: "ai", index })) slotEl.classList.add("combat-target");
		if (onClick) {
			const allowClick = zoneId === "ai-field"
				? (selectedAttackerPos === null || currentPhase !== "COMBAT" || !isMyTurn || canSelectCombatTarget({ type: "ally", side: "ai", index }))
				: (zoneId !== "you-field" || currentPhase !== "COMBAT" || canSelectCombatAttacker(index));
			if (allowClick) {
				slotEl.classList.add("clickable");
				slotEl.onclick = () => {
					const target = { cardId, side, lane, index } as const;
					if (isMobileGameplay() && currentPhase !== "COMBAT" && !activationReady) {
						setInspector(target);
						return;
					}
					onClick(index);
				};
				if (zoneId === "ai-field" && isMyTurn && currentPhase === "COMBAT" && selectedAttackerPos !== null && canSelectCombatTarget({ type: "ally", side: "ai", index })) {
					(slotEl as HTMLElement & { __attackHoverCleanup?: (() => void) | null }).__attackHoverCleanup = bindAttackTargetHover(slotEl);
				}
			}
		} else {
			slotEl.classList.add("clickable");
			slotEl.onclick = () => {
				const target = { cardId, side, lane, index } as const;
				setInspector(target);
			};
		}
	}
	previousLaneCards[zoneId] = cards.slice();
}

function renderLeaderSlot(slotId: "you-leader" | "ai-leader", leaderId: string, currentHpValue?: number): void {
	const slotEl = document.getElementById(slotId);
	if (!slotEl) return;
	const leader = String(leaderId || "").trim();
	const side: BattleSide = slotId === "you-leader" ? "you" : "ai";
	const cardEl = syncBoardCard(slotEl, leader, { cardId: leader, side, lane: "leader" });
	if (!cardEl) return;
	const tapped = side === "you" ? currentMyLeaderTapped : currentEnemyLeaderTapped;
	const leaderPowerReady = side === "you" && hasManualLeaderPower(leader) && canUseLeaderPower();
	cardEl.classList.toggle("tapped", tapped);
	cardEl.classList.toggle("just-untapped", untapPulseBySide[side] && justUntappedLeaderBySide[side]);
	setChosenReady(cardEl, leaderPowerReady);
	cardEl.style.width = "100%";
	cardEl.style.height = "100%";
	cardEl.style.margin = "0";

	const baseMaxHp = Number(resolveCard(leader)?.hp || 20);
	const currentHp = Math.max(0, Number(currentHpValue ?? baseMaxHp));
	const maxHp = getLeaderMaxHpValue(side, leader);
	const resistanceFromEquip = getLeaderEquipResistanceBonus(side);
	appendVitalTag(cardEl, side === "you" ? currentMyLeaderVitalMarks : currentEnemyLeaderVitalMarks);
	appendSpiderTag(cardEl, side === "you" ? currentMyLeaderSpiderMarks : currentEnemyLeaderSpiderMarks);
	appendChosenStatsBar(cardEl, { hp: currentHp, maxHp, resistance: resistanceFromEquip });
	appendEquipAttachTag(cardEl, side, null);
	slotEl.onmousemove = () => setHoveredInspector({ cardId: leader, side, lane: "leader" });
	slotEl.onmouseleave = () => setHoveredInspector(null);
	slotEl.onclick = () => {
		const target = { cardId: leader, side, lane: "leader" } as const;
		setInspector(target);
	};

}

function getFieldVitalMarksForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMyFieldVitalMarks : currentEnemyFieldVitalMarks;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) && value > 0 ? value : 0;
}

function getFieldBloodMarksForSide(side: BattleSide, index: number): number {
	const source = side === "you" ? currentMyFieldBloodMarks : currentEnemyFieldBloodMarks;
	const value = Number(source[index] || 0);
	return Number.isFinite(value) && value > 0 ? value : 0;
}

function getDisplayedFieldMaxHp(side: BattleSide, index: number, cardId: string): number {
	const baseMaxHp = Number(resolveCard(cardId)?.hp || 1);
	return Math.max(1, baseMaxHp
		+ getFieldVitalMarksForSide(side, index)
		+ getFieldBlessingForSide(side, index)
		+ getAttachedSupportNumericBonusForSide(side, index, "hpBonus")
		+ getAuraHpBonusForSide(side, cardId));
}

function appendMarkerTag(cardEl: HTMLElement, text: string, background: string, color: string): void {
	const offsetIndex = cardEl.querySelectorAll(":scope > .markerTag").length;
	const tag = document.createElement("div");
	tag.className = "markerTag";
	tag.textContent = text;
	tag.style.top = `${4 + (offsetIndex * 20)}px`;
	tag.style.background = background;
	tag.style.color = color;
	cardEl.appendChild(tag);
}

function appendVitalTag(cardEl: HTMLElement, marks: number): void {
	const total = Math.max(0, Number(marks || 0));
	if (!total) return;
	appendMarkerTag(cardEl, `🍀 ${total}`, "rgba(22, 101, 52, 0.92)", "#f0fdf4");
}

function appendSpiderTag(cardEl: HTMLElement, marks: number): void {
	const total = Math.max(0, Number(marks || 0));
	if (!total) return;
	appendMarkerTag(cardEl, `🕷 ${total}`, "rgba(17, 24, 39, 0.94)", "#f9fafb");
}

function appendBloodTag(cardEl: HTMLElement, marks: number): void {
	const total = Math.max(0, Number(marks || 0));
	if (!total) return;
	appendMarkerTag(cardEl, `🩸 ${total}`, "rgba(153, 27, 27, 0.94)", "#fef2f2");
}

function getFragImage(playerState: any): string {
	const leader = resolveCard(String(playerState?.leaderId || ""));
	const source = String(playerState?.filiacao || leader?.filiacao || leader?.classe || "");
	const normalized = normalizeKind(source);
	if (normalized.includes("arcan")) return asAssetPath("fragments/layout-fragmento_arcano.png");
	if (normalized.includes("marcial")) return asAssetPath("fragments/layout-fragmento_marcial.png");
	if (normalized.includes("santa") || normalized.includes("relig")) return asAssetPath("fragments/layout-fragmento_religioso.png");
	if (normalized.includes("sombr")) return asAssetPath("fragments/layout-fragmento_sombras.png");
	return asAssetPath("publicadas/fragments/FRAGMENTOS.thumb.webp");
}

function renderFragments(containerId: "you-fragsDock" | "ai-fragsDock", total: unknown, maxTotal: unknown, fragImage: string, spentFirst: boolean = false): void {
	const container = document.getElementById(containerId);
	if (!container) return;
	const existing = Array.from(container.querySelectorAll<HTMLElement>(":scope > .fragToken"));
	const tokens: HTMLElement[] = [];
	const cap = Math.max(0, Math.min(10, Number(maxTotal || 10)));
	const amount = Math.max(0, Math.min(cap, Number(total || 0)));
	const activeStartIndex = spentFirst ? 1 : 0;
	const fragmentBackImage = asAssetPath(CARD_BACK_ASSET);
	for (let index = 0; index < cap; index += 1) {
		const token = existing[index] || document.createElement("div");
		token.classList.add("fragToken", "ready");
		token.style.setProperty("--frag-img", `url('${fragImage}')`);
		token.style.setProperty("--frag-back-img", `url('${fragmentBackImage}')`);
		token.classList.toggle("spent", spentFirst && index === 0);
		token.title = spentFirst && index === 0 ? "Fragmento indisponível por Caminhos Perigosos" : "";
		token.classList.toggle("on", index >= activeStartIndex && index < activeStartIndex + amount);
		tokens.push(token);
	}
	reconcileChildren(container, tokens);
}

function formatPhaseLabel(phase: unknown): string {
	const value = String(phase || "—");
	if (value === "MULLIGAN") return "Mulligan";
	if (value === "INITIAL") return "Inicial";
	return value;
}

function asStringArray(value: any): string[] {
	if (!value) return [];
	if (Array.isArray(value)) return value.map((v) => String(v));
	if (typeof value[Symbol.iterator] === "function") return Array.from(value as Iterable<any>).map((v) => String(v));
	if (typeof value === "object") return Object.keys(value).filter((k) => /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b)).map((k) => String(value[k]));
	return [];
}

function asNumberArray(value: any): number[] {
	if (!value) return [];
	if (Array.isArray(value)) return value.map((v) => Number(v || 0));
	if (typeof value[Symbol.iterator] === "function") return Array.from(value as Iterable<any>).map((v) => Number(v || 0));
	if (typeof value === "object") {
		return Object.keys(value)
			.filter((k) => /^\d+$/.test(k))
			.sort((a, b) => Number(a) - Number(b))
			.map((k) => Number(value[k] || 0));
	}
	return [];
}

function asBoolArray(value: any): boolean[] {
	if (!value) return [];
	if (Array.isArray(value)) return value.map((v) => !!v);
	if (typeof value[Symbol.iterator] === "function") return Array.from(value as Iterable<any>).map((v) => !!v);
	if (typeof value === "object") {
		return Object.keys(value)
			.filter((k) => /^\d+$/.test(k))
			.sort((a, b) => Number(a) - Number(b))
			.map((k) => !!value[k]);
	}
	return [];
}

function inferSlotFromState(state: any): "p1" | "p2" | null {
	const resolvedSessionId = selfSessionId || (typeof room?.sessionId === "string" ? room.sessionId : null);
	if (!resolvedSessionId) return null;
	const players = state?.players;
	if (!players) return null;
	if (typeof players.get === "function") {
		const p = players.get(resolvedSessionId);
		if (p?.slot === "p1" || p?.slot === "p2") return p.slot;
	}
	const byKey = players[resolvedSessionId];
	if (byKey?.slot === "p1" || byKey?.slot === "p2") return byKey.slot;
	for (const key of Object.keys(players)) {
		const p = players[key];
		if (p?.sessionId === resolvedSessionId && (p?.slot === "p1" || p?.slot === "p2")) return p.slot;
	}
	return null;
}

function getPublicPlayerName(state: any, targetSlot: "p1" | "p2"): string {
	const fallback = targetSlot === "p1" ? "Jogador 1" : "Jogador 2";
	const players = state?.players;
	if (!players || typeof players !== "object") return fallback;
	if (typeof players.forEach === "function") {
		let resolvedName = "";
		players.forEach((player: any) => {
			if (player?.slot !== targetSlot || resolvedName) return;
			resolvedName = String(player?.displayName || "").trim();
		});
		return resolvedName || fallback;
	}
	for (const player of Object.values(players as Record<string, any>)) {
		if (player?.slot !== targetSlot) continue;
		const displayName = String(player?.displayName || "").trim();
		return displayName || fallback;
	}
	return fallback;
}

function getPublicPlayerAvatar(state: any, targetSlot: "p1" | "p2"): string {
	const players = state?.players;
	if (!players || typeof players !== "object") return "";
	if (typeof players.forEach === "function") {
		let avatarId = "";
		players.forEach((player: any) => {
			if (player?.slot !== targetSlot || avatarId) return;
			avatarId = String(player?.avatarId || "").trim();
		});
		return avatarId;
	}
	for (const player of Object.values(players as Record<string, any>)) {
		if (player?.slot === targetSlot) return String(player?.avatarId || "").trim();
	}
	return "";
}

function setArenaAvatar(avatarEl: HTMLImageElement | null, avatarId: string, playerName: string): void {
	if (!avatarEl) return;
	const avatarPath = AVATAR_PATHS[avatarId];
	avatarEl.hidden = !avatarPath;
	if (!avatarPath) {
		avatarEl.removeAttribute("src");
		avatarEl.alt = "";
		return;
	}
	if (avatarEl.getAttribute("src") !== avatarPath) avatarEl.src = avatarPath;
	avatarEl.alt = `Avatar de ${playerName}`;
}

function syncArenaPlayerNames(state: any): void {
	const mySlot = slot === "p2" ? "p2" : "p1";
	const enemySlot = mySlot === "p1" ? "p2" : "p1";
	const myNameEl = document.getElementById("youName");
	const enemyNameEl = document.getElementById("aiName");
	const myName = getPublicPlayerName(state, mySlot);
	const enemyName = getPublicPlayerName(state, enemySlot);
	publicPlayerNames[mySlot] = myName;
	publicPlayerNames[enemySlot] = enemyName;
	if (myNameEl) myNameEl.textContent = myName;
	if (enemyNameEl) enemyNameEl.textContent = enemyName;
	setArenaAvatar(document.getElementById("youAvatar") as HTMLImageElement | null, getPublicPlayerAvatar(state, mySlot), myName);
	setArenaAvatar(document.getElementById("aiAvatar") as HTMLImageElement | null, getPublicPlayerAvatar(state, enemySlot), enemyName);
}

function syncHandTitles(state: any): void {
	const enemyHandTitleEl = document.querySelector("#enemyHandDock .handDockTitle") as HTMLElement | null;
	const myHandTitleEl = document.querySelector("#youHandDock .handDockTitle") as HTMLElement | null;
	const enemyHandEl = document.getElementById("aiHand");
	const myHandEl = document.getElementById("youHand");
	if (!enemyHandTitleEl || !myHandTitleEl || !enemyHandEl || !myHandEl) return;
	if (!isSpectator) {
		enemyHandTitleEl.textContent = "Mão do Oponente";
		myHandTitleEl.textContent = "Sua Mão";
		enemyHandEl.setAttribute("aria-label", "Mão do oponente");
		myHandEl.setAttribute("aria-label", "Sua mão");
		return;
	}
	const mySlot = slot === "p2" ? "p2" : "p1";
	const enemySlot = mySlot === "p1" ? "p2" : "p1";
	const myName = getPublicPlayerName(state, mySlot);
	const enemyName = getPublicPlayerName(state, enemySlot);
	myHandTitleEl.textContent = `Mão de ${myName}`;
	enemyHandTitleEl.textContent = `Mão de ${enemyName}`;
	myHandEl.setAttribute("aria-label", `Mão de ${myName}`);
	enemyHandEl.setAttribute("aria-label", `Mão de ${enemyName}`);
}

function updateArenaTurnPriority(myTurn: boolean): void {
	const myArena = document.getElementById("youArena");
	const enemyArena = document.getElementById("opArena");
	if (!myArena || !enemyArena) return;
	const applyState = (el: HTMLElement, active: boolean, muted: boolean) => {
		el.classList.toggle("arenaTurnActive", active);
		el.classList.toggle("arenaTurnMuted", muted);
		el.classList.toggle("arenaTurnNeutral", !active && !muted);
	};
	if (isSpectator) {
		applyState(myArena, false, false);
		applyState(enemyArena, false, false);
		return;
	}
	applyState(myArena, myTurn, !myTurn);
	applyState(enemyArena, !myTurn, myTurn);
}

function requestMatchNotice(kind: "concede" | "leave", onConfirm: () => void): void {
	const dialog = document.getElementById("matchNoticeDialog") as HTMLDialogElement | null;
	const title = document.getElementById("matchNoticeTitle");
	const text = document.getElementById("matchNoticeText");
	const confirmButton = document.getElementById("matchNoticeConfirm");
	if (!dialog || !title || !text || !confirmButton || dialog.open) return;
	title.textContent = kind === "concede" ? "Conceder a partida?" : "Sair da partida?";
	text.textContent = kind === "concede"
		? "Ao conceder, a partida termina e o oponente vence. Esta ação não pode ser desfeita."
		: "A partida ainda está em andamento. Você será desconectado e voltará ao lobby.";
	confirmButton.textContent = kind === "concede" ? "Conceder partida" : "Sair da sala";
	dialog.returnValue = "cancel";
	dialog.onclose = () => {
		if (dialog.returnValue === "confirm") onConfirm();
	};
	dialog.showModal();
}

function goLobby() {
	clearMatchReconnectTimer();
	const endpoint = view.endpointEl?.value?.trim() || resolveServerEndpoint(window.location.search);
	const search = new URLSearchParams(window.location.search);
	const lobbyPath = search.get("solo") === "1" ? "./solo-lobby.html" : "./lobby.html";
	const targetUrl = `${lobbyPath}?endpoint=${encodeURIComponent(endpoint)}`;
	const activeRoom = room;
	room = null;
	if (activeRoom && typeof activeRoom.leave === "function") {
		void Promise.resolve(activeRoom.leave()).catch(() => undefined).finally(() => {
			window.location.href = targetUrl;
		});
		setTimeout(() => {
			if (window.location.href !== targetUrl) window.location.href = targetUrl;
		}, 500);
		return;
	}
	window.location.href = targetUrl;
}

function clearSpectatorReconnectTimer() {
	if (spectatorReconnectTimer) {
		window.clearTimeout(spectatorReconnectTimer);
		spectatorReconnectTimer = null;
	}
}

function clearMatchReconnectTimer() {
	if (matchReconnectTimer) {
		window.clearTimeout(matchReconnectTimer);
		matchReconnectTimer = null;
	}
}

function showReconnectOverlay(
	state: "reconnecting" | "waiting" | "success" | "failed",
	title: string,
	text: string,
	status: string
) {
	if (reconnectOverlayHideTimer) {
		window.clearTimeout(reconnectOverlayHideTimer);
		reconnectOverlayHideTimer = null;
	}
	const modal = document.getElementById("reconnectModal") as HTMLElement | null;
	const titleEl = document.getElementById("reconnectTitle");
	const textEl = document.getElementById("reconnectText");
	const attemptEl = document.getElementById("reconnectAttempt");
	if (!modal) return;
	modal.dataset.state = state;
	if (titleEl) titleEl.textContent = title;
	if (textEl) textEl.textContent = text;
	if (attemptEl) attemptEl.textContent = status;
	modal.style.display = "flex";
}

function showReconnectSuccess(message: string) {
	showReconnectOverlay("success", "Conexão restabelecida", message, "Retomando a partida...");
	reconnectOverlayHideTimer = window.setTimeout(() => {
		const modal = document.getElementById("reconnectModal") as HTMLElement | null;
		if (modal) modal.style.display = "none";
		reconnectOverlayHideTimer = null;
	}, 850);
}

function showOpponentReconnecting(msg: any) {
	if (isMatchFinished) return;
	const graceSeconds = Number(msg?.graceSeconds) || 60;
	showReconnectOverlay(
		"waiting",
		"Oponente reconectando",
		"A conexão do seu oponente foi interrompida. A partida está reservada enquanto ele tenta voltar.",
		`Aguardando retorno por até ${graceSeconds} segundos`
	);
	logText("A conexão do oponente caiu. Aguardando reconexão...");
}

function showOpponentReconnected() {
	if (isMatchFinished) return;
	showReconnectSuccess("Seu oponente voltou à partida.");
	logText("Oponente reconectado à partida.");
}

function captureMatchReconnectionToken(activeRoom: any) {
	matchReconnectionToken = String(activeRoom?.reconnectionToken || matchReconnectionToken || "");
}

async function reconnectActiveMatch(): Promise<boolean> {
	if (isSpectator || !matchReconnectionToken) return false;
	try {
		reportClientDiagnostic("reconnect_attempt", `attempt=${matchReconnectAttempts}`);
		const endpoint = view.endpointEl?.value.trim() || resolveServerEndpoint(window.location.search);
		client = client || await connectClient(endpoint);
		const nextRoom = await client.reconnect(matchReconnectionToken);
		room = nextRoom;
		roomId = nextRoom.id;
		selfSessionId = typeof nextRoom?.sessionId === "string" ? nextRoom.sessionId : selfSessionId;
		captureMatchReconnectionToken(nextRoom);
		bindActiveMatchRoom();
		logText("Reconectado à partida.");
		reportClientDiagnostic("reconnect_success", `attempt=${matchReconnectAttempts}`);
		showReconnectSuccess("A partida foi recuperada com sucesso.");
		matchReconnectAttempts = 0;
		nextRoom.send("request_connection_status");
		return true;
	} catch (error) {
		reportClientDiagnostic("reconnect_failure", String(error));
		log("ERROR", { text: `Falha ao reconectar partida: ${String(error)}` });
		return false;
	}
}

function scheduleMatchReconnect(code: number) {
	if (matchReconnectAttempts === 0) reportClientDiagnostic("websocket_leave", "room.onLeave", code);
	if (isMatchFinished) {
		setTimeout(() => goLobby(), 900);
		return;
	}
	if (isSpectator || !matchReconnectionToken) {
		log("DISCONNECTED", { code, text: "Conexão encerrada. Voltando ao lobby..." });
		showReconnectOverlay("failed", "Conexão encerrada", "Não foi possível manter esta partida ativa.", "Voltando ao lobby...");
		setTimeout(() => goLobby(), 1600);
		return;
	}
	if (matchReconnectAttempts >= MATCH_RECONNECT_MAX_ATTEMPTS) {
		log("DISCONNECTED", { code, text: "Não foi possível reconectar. Voltando ao lobby..." });
		showReconnectOverlay("failed", "Não foi possível reconectar", "A partida não respondeu dentro do tempo limite.", "Voltando ao lobby...");
		setTimeout(() => goLobby(), 1600);
		return;
	}
	clearMatchReconnectTimer();
	const nextAttempt = matchReconnectAttempts + 1;
	matchReconnectAttempts = nextAttempt;
	const retryDelayMs = Math.min(1000 + ((nextAttempt - 1) * 500), 5000);
	logText(`Reconectando partida (${nextAttempt}/${MATCH_RECONNECT_MAX_ATTEMPTS})...`);
	const reconnectText = navigator.onLine
		? "A conexão ficou instável. Aguarde enquanto recuperamos a partida."
		: "Seu dispositivo está sem internet. A partida voltará assim que a conexão retornar.";
	showReconnectOverlay(
		"reconnecting",
		"Reconectando à partida",
		reconnectText,
		`Tentativa ${nextAttempt} de ${MATCH_RECONNECT_MAX_ATTEMPTS}`
	);
	matchReconnectTimer = window.setTimeout(() => {
		void reconnectActiveMatch().then((ok) => {
			if (!ok) scheduleMatchReconnect(code);
		});
	}, retryDelayMs);
}

async function reconnectSpectator(): Promise<boolean> {
	if (!isSpectator || !spectatorMatchRoomId || !view.endpointEl) return false;
	try {
		const endpoint = view.endpointEl.value.trim();
		const targetJoinRoomId = await resolveSpectatorRoomId(endpoint, spectatorMatchRoomId);
		room = await joinMatchById(client, targetJoinRoomId, {});
		roomId = room.id;
		selfSessionId = typeof room?.sessionId === "string" ? room.sessionId : selfSessionId;
		slot = "p1";
		bindActiveMatchRoom();
		logText("Reconectado ao modo espectador.");
		showReconnectSuccess("A transmissão da partida foi recuperada.");
		spectatorReconnectAttempts = 0;
		return true;
	} catch (error) {
		log("ERROR", { text: `Falha ao reconectar espectador: ${String(error)}` });
		return false;
	}
}

function scheduleSpectatorReconnect(code: number) {
	if (isMatchFinished) return;
	if (!isSpectator || !spectatorMatchRoomId) {
		showReconnectOverlay("failed", "Conexão encerrada", "Não foi possível recuperar a transmissão.", "Voltando ao lobby...");
		setTimeout(() => goLobby(), 1600);
		return;
	}
	if (spectatorReconnectAttempts >= 3) {
		log("DISCONNECTED", { code, text: "Conexão do espectador encerrada. Voltando ao lobby..." });
		showReconnectOverlay("failed", "Não foi possível reconectar", "A transmissão não respondeu dentro do tempo limite.", "Voltando ao lobby...");
		setTimeout(() => goLobby(), 1600);
		return;
	}
	clearSpectatorReconnectTimer();
	const nextAttempt = spectatorReconnectAttempts + 1;
	spectatorReconnectAttempts = nextAttempt;
	logText(`Reconectando espectador (${nextAttempt}/3)...`);
	showReconnectOverlay(
		"reconnecting",
		"Reconectando à partida",
		navigator.onLine ? "A conexão com a transmissão foi interrompida." : "Seu dispositivo está sem internet.",
		`Tentativa ${nextAttempt} de 3`
	);
	spectatorReconnectTimer = window.setTimeout(() => {
		void reconnectSpectator().then((ok) => {
			if (!ok) scheduleSpectatorReconnect(code);
		});
	}, 700);
}

function bindFieldActivationMessages(boundRoom: any): void {
	fieldActivationReady.clear();
	boundRoom.onMessage("field_activation_state", (payload: { ready?: { pos: number; cardId: string }[] }) => {
		if (isSpectator || room !== boundRoom) return;
		fieldActivationReady.clear();
		for (const entry of Array.isArray(payload?.ready) ? payload.ready : []) {
			if (Number.isInteger(entry.pos) && entry.pos >= 0 && entry.pos < 5 && typeof entry.cardId === "string") fieldActivationReady.set(entry.pos, entry.cardId);
		}
		renderMyField(currentMyField, currentMyFieldHp);
	});
	if (!isSpectator) boundRoom.send("request_field_activations");
}

function bindActiveMatchRoom() {
	if (!room) return;
	bindFieldActivationMessages(room);
	bindMatchHandlers(room, {
		presentation: combatPresentation,
		onAssignSlot: (msg) => {
			isSpectator = msg?.spectator === true || isSpectator;
			slot = isSpectator ? "p1" : (msg?.slot || null);
			selfSessionId = typeof msg?.sessionId === "string" ? msg.sessionId : null;
			log("ASSIGN_SLOT", msg);
		},
		onCardPlayed: (msg) => {
			diaryCardPlayed(msg);
			flashPlayedCard(msg);
			const side = sideFromServerSlot((msg?.slot || "") as "p1" | "p2");
			if (!side) return;
			if (String(msg?.lane || "") !== "field") return;
			const targetPos = Number(msg?.targetPos);
			if (!Number.isInteger(targetPos) || targetPos < 0) return;
			if (msg?.canAttackThisTurn === true) summonedBySide[side].delete(targetPos);
			else summonedBySide[side].add(targetPos);
		},
		onEffectChoice: (msg) => {
			if (!isSpectator) showEffectChoiceModal(msg);
		},
		onRevealTopCard: (msg) => {
			if (!isSpectator) showRevealCardModal(msg);
		},
		onHandAddition: msg => showRevealCardModal(msg, true),
		onOpponentReconnecting: showOpponentReconnecting,
		onOpponentReconnected: showOpponentReconnected,
		onError: (msg) => log("ERROR", msg),
		onLeave: (code) => {
			hideCardChoiceModal(false);
			hideChoiceWaitingModal();
			if (isSpectator) {
				scheduleSpectatorReconnect(code);
				return;
			}
			scheduleMatchReconnect(code);
		},
		onLog: (name, msg) => {
			handleDeckLogEvent(name, msg);
			if (name === "ATTACK_RESOLVED") diaryAttackResolved(msg);
			else if (name === "TURN_START") diaryTurnStart(msg);
			else if (name === "EFFECT") diaryEffect(msg);
			else if (name === "CHOICE_WAITING") {
				if (!isSpectator) {
					showChoiceWaitingModal(msg);
					logText(`⏳ Seu oponente está escolhendo: ${String(msg?.title || "uma opção")}.`);
				}
			}
			else if (name === "CHOICE_WAITING_END") {
				if (!isSpectator) hideChoiceWaitingModal();
			}
			else if (name === "MATCH_ENDED") {
				const winner = ownerLabel(String(msg?.winner || ""));
				logText(`🏁 Partida encerrada. Vencedor: ${winner}.`);
				isMatchFinished = true;
				hideCardChoiceModal(false);
				hideChoiceWaitingModal();
				const seq = Number(msg?.seq ?? -1);
				if (seq !== lastMatchEndSeq) {
					lastMatchEndSeq = seq;
					const result = describeMatchEnded(msg);
					showVictory(result);
				}
			}
			if (name === "EFFECT") {
				const side = sideFromServerSlot((msg?.slot || "") as "p1" | "p2");
				const effect = String(msg?.effect || "").trim();
				if (side && ["valbrak_citizen_boost", "ademais_spider_burst", "leafae_vital_guard"].includes(effect)) {
					animateChosenPowerActivation(side);
				}
			}
			if (name === "TURN_START") {
				const side = sideFromServerSlot((msg?.turnSlot || "") as "p1" | "p2");
				if (side) {
					justUntappedBySide[side] = new Set(tappedBySide[side]);
					justUntappedLeaderBySide[side] = tappedLeaderBySide[side];
					tappedBySide[side].clear();
					tappedLeaderBySide[side] = false;
					untapPulseBySide[side] = true;
					setTimeout(() => {
						untapPulseBySide[side] = false;
						justUntappedBySide[side].clear();
						justUntappedLeaderBySide[side] = false;
					}, 260);
					summonedBySide[side].clear();
					playTurnSfx();
					showTurnBanner(side === "you", isSpectator ? `Turno de ${String(msg?.turnSlot || "") === "p2" ? publicPlayerNames.p2 : publicPlayerNames.p1}` : undefined);
				}
			}
			if (name === "ATTACK_RESOLVED") {
				const side = sideFromServerSlot((msg?.attackerSlot || "") as "p1" | "p2");
				const attackerPos = Number(msg?.attackerPos);
				if (!side) return;
				if (Number.isInteger(attackerPos) && attackerPos >= 0) tappedBySide[side].add(attackerPos);
				if (msg?.attackerLeader === true || msg?.attacker === "leader" || attackerPos === -1) tappedLeaderBySide[side] = true;
			}
		},
		onStateSync: function syncState(state) {
			if (!bypassFlashDefer && String(state?.phase || "") === "IN_MATCH" && isCardFlashActive()) {
				runAfterCardFlash(() => { bypassFlashDefer = true; try { syncState(state); } finally { bypassFlashDefer = false; } });
				return;
			}
			if (String(state?.phase || "") === "FINISHED") isMatchFinished = true;
			if (view.turnPhaseEl) view.turnPhaseEl.textContent = formatPhaseLabel(state?.game?.phase);
			if (view.roomIdViewEl) view.roomIdViewEl.textContent = roomId ?? "—";
			if (view.slotEl) view.slotEl.textContent = isSpectator ? "Espectador" : (slot ?? "—");
			if (view.turnEl) view.turnEl.textContent = String(state?.game?.turn ?? "—");
			if (view.turnSlotEl) view.turnSlotEl.textContent = String(state?.game?.turnSlot ?? "—");
			if (view.p1HpEl) view.p1HpEl.textContent = String(state?.game?.p1?.hp ?? "—");
			if (view.p2HpEl) view.p2HpEl.textContent = String(state?.game?.p2?.hp ?? "—");
			if (view.p1FragmentsEl) view.p1FragmentsEl.textContent = String(state?.game?.p1?.fragments ?? "—");
			if (view.p2FragmentsEl) view.p2FragmentsEl.textContent = String(state?.game?.p2?.fragments ?? "—");
			if (view.p1HandCountEl) view.p1HandCountEl.textContent = String(state?.game?.p1?.hand?.length ?? "—");
			if (view.p2HandCountEl) view.p2HandCountEl.textContent = String(state?.game?.p2?.hand?.length ?? "—");

			if (isSpectator && !slot) slot = "p1";
			if (!slot && !isSpectator) slot = inferSlotFromState(state);
			if (!slot) return;
			syncArenaPlayerNames(state);
			syncHandTitles(state);

			const previousMyField = currentMyField.slice();
			const previousMyFieldHp = currentMyFieldHp.slice();
			const previousMySupport = currentMySupport.slice();
			const previousMyEnv = currentMyEnv;
			const previousMyDeckLen = currentMyDeck.length;
			const previousEnemyDeckLen = currentEnemyDeck.length;
			const previousPhase = currentPhase;
			const previousMyGrave = currentMyGrave.slice();
			const previousMyBanished = currentMyBanished.slice();
			const previousMyHand = previousHandCards.youHand.slice();
			let myHandTransferSnapshots = new Map<string, HandTransferSnapshot[]>();
			const previousEnemyHand = previousHandCards.aiHand.slice();
			let enemyHandTransferSnapshots = new Map<string, HandTransferSnapshot[]>();
			const previousEnemyField = currentEnemyField.slice();
			const previousEnemyFieldHp = currentEnemyFieldHp.slice();
			const previousEnemySupport = currentEnemySupport.slice();
			const previousEnemyEnv = currentEnemyEnv;
			const previousEnemyGrave = currentEnemyGrave.slice();
			const previousEnemyBanished = currentEnemyBanished.slice();
			let boardTransferSnapshots = new Map<string, LaneTransferSnapshot[]>();
			const previousMyLeader = currentMyLeader;
			const previousMyLeaderHp = currentMyLeaderHp;
			const previousEnemyLeader = currentEnemyLeader;
			const previousEnemyLeaderHp = currentEnemyLeaderHp;

			const my = slot === "p1" ? state?.game?.p1 : state?.game?.p2;
			const enemy = slot === "p1" ? state?.game?.p2 : state?.game?.p1;
			currentMyFragments = Number(my?.fragments ?? 0);
			currentEnemyFragments = Number(enemy?.fragments ?? 0);
			syncTurnCounts(Number(state?.game?.turn ?? 0), state?.game?.starterSlot);
			const hand = asStringArray(my?.hand);
			currentMyHand = hand.slice();
			currentMyDeck = asStringArray(my?.deck);
			currentMyGrave = asStringArray(my?.grave);
			currentMyBanished = asStringArray((my as any)?.banished || (my as any)?.ban);
			const myField = asStringArray(my?.field);
			const myFieldHp = asNumberArray(my?.fieldHp);
			const myFieldAtkTemp = asNumberArray((my as any)?.fieldAtkTemp);
			const myFieldAtkPerm = asNumberArray((my as any)?.fieldAtkPerm);
			const myFieldAcPerm = asNumberArray((my as any)?.fieldAcPerm);
			const myFieldBlessing = asNumberArray((my as any)?.fieldBlessing);
			const myFieldBlood = asNumberArray((my as any)?.fieldBloodMarks);
			const myFieldVital = asNumberArray((my as any)?.fieldVitalMarks);
			const myFieldTapped = asBoolArray((my as any)?.fieldTapped);
			tappedBySide.you.clear();
			for (let i = 0; i < myFieldTapped.length; i += 1) if (myFieldTapped[i]) tappedBySide.you.add(i);
			currentMyField = myField;
			currentMyFieldHp = myFieldHp;
			currentMyFieldAtkTemp = myFieldAtkTemp;
			currentMyFieldAtkPerm = myFieldAtkPerm;
			currentMyFieldAcPerm = myFieldAcPerm;
			currentMyFieldBlessing = myFieldBlessing;
			currentMyFieldBloodMarks = myFieldBlood;
			currentMyFieldVitalMarks = myFieldVital;
			const mySupport = asStringArray(my?.support);
			currentMySupport = mySupport;
			currentMySupportAttach = asNumberArray((my as any)?.supportAttachTo);
			currentMySupportCounters = asNumberArray((my as any)?.supportCounters);
			currentMyEnv = String(my?.env || "") || null;
			currentMyLeader = String(my?.leaderId || "");
			currentMySleeve = String((my as any)?.sleeveId || "");
			currentMyPlaymat = String((my as any)?.playmatId || "");
			currentMyLeaderHp = Number(my?.hp ?? 0);
			currentMyLeaderTapped = !!(my as any)?.leaderTapped;
			currentMyLeaderBlessing = Number((my as any)?.leaderBlessing || 0);
			currentMyLeaderVitalMarks = Number((my as any)?.leaderVitalMarks || 0);
			currentMyLeaderSpiderMarks = Number((my as any)?.leaderSpiderMarks || 0);
			const enemyField = asStringArray(enemy?.field);
			currentEnemyDeck = asStringArray(enemy?.deck);
			currentEnemyGrave = asStringArray(enemy?.grave);
			currentEnemyBanished = asStringArray((enemy as any)?.banished || (enemy as any)?.ban);
			const enemyFieldHp = asNumberArray(enemy?.fieldHp);
			const enemyFieldAtkTemp = asNumberArray((enemy as any)?.fieldAtkTemp);
			const enemyFieldAtkPerm = asNumberArray((enemy as any)?.fieldAtkPerm);
			const enemyFieldAcPerm = asNumberArray((enemy as any)?.fieldAcPerm);
			const enemyFieldBlessing = asNumberArray((enemy as any)?.fieldBlessing);
			const enemyFieldBlood = asNumberArray((enemy as any)?.fieldBloodMarks);
			const enemyFieldVital = asNumberArray((enemy as any)?.fieldVitalMarks);
			const enemyFieldTapped = asBoolArray((enemy as any)?.fieldTapped);
			tappedBySide.ai.clear();
			for (let i = 0; i < enemyFieldTapped.length; i += 1) if (enemyFieldTapped[i]) tappedBySide.ai.add(i);
			currentEnemyField = enemyField;
			currentEnemyFieldHp = enemyFieldHp;
			currentEnemyFieldAtkTemp = enemyFieldAtkTemp;
			currentEnemyFieldAtkPerm = enemyFieldAtkPerm;
			currentEnemyFieldAcPerm = enemyFieldAcPerm;
			currentEnemyFieldBlessing = enemyFieldBlessing;
			currentEnemyFieldBloodMarks = enemyFieldBlood;
			currentEnemyFieldVitalMarks = enemyFieldVital;
			const enemySupport = asStringArray(enemy?.support);
			currentEnemySupport = enemySupport;
			currentEnemySupportAttach = asNumberArray((enemy as any)?.supportAttachTo);
			currentEnemySupportCounters = asNumberArray((enemy as any)?.supportCounters);
			const enemyEnv = String(enemy?.env || "") || null;
			currentEnemyEnv = enemyEnv;
			currentEnemySleeve = String((enemy as any)?.sleeveId || "");
			currentEnemyPlaymat = String((enemy as any)?.playmatId || "");
			currentEnemyLeader = String(enemy?.leaderId || "");
			currentEnemyLeaderHp = Number(enemy?.hp ?? 0);
			currentEnemyLeaderTapped = !!(enemy as any)?.leaderTapped;
			currentEnemyLeaderBlessing = Number((enemy as any)?.leaderBlessing || 0);
			currentEnemyLeaderVitalMarks = Number((enemy as any)?.leaderVitalMarks || 0);
			currentEnemyLeaderSpiderMarks = Number((enemy as any)?.leaderSpiderMarks || 0);
			const myHandChanged = !sameStringArray(previousMyHand, hand);
			const enemyHandCount = Number(enemy?.hand?.length ?? 0);
			const enemyHandChanged = previousEnemyHand.length !== enemyHandCount;
			const myBoardChanged = !sameStringArray(previousMyField, myField) || !sameStringArray(previousMySupport, mySupport) || !sameStringArray(previousMyGrave, currentMyGrave) || !sameStringArray(previousMyBanished, currentMyBanished);
			const enemyBoardChanged = !sameStringArray(previousEnemyField, enemyField) || !sameStringArray(previousEnemySupport, enemySupport) || !sameStringArray(previousEnemyGrave, currentEnemyGrave) || !sameStringArray(previousEnemyBanished, currentEnemyBanished);
			if (myHandChanged) myHandTransferSnapshots = captureHandTransferSnapshots("youHand");
			if (enemyHandChanged) enemyHandTransferSnapshots = captureHandTransferSnapshots("aiHand");
			if (myBoardChanged || enemyBoardChanged) boardTransferSnapshots = captureLaneTransferSnapshots(["you-field", "you-support", "ai-field", "ai-support"]);
			const myBoardCardsToPiles = getBoardCardsMovingToPiles(previousMyField, myField, previousMySupport, mySupport, previousMyGrave, currentMyGrave, previousMyBanished, currentMyBanished);
			const enemyBoardCardsToPiles = getBoardCardsMovingToPiles(previousEnemyField, enemyField, previousEnemySupport, enemySupport, previousEnemyGrave, currentEnemyGrave, previousEnemyBanished, currentEnemyBanished);
			queueLanePileFlights("you-field", myBoardCardsToPiles.field);
			queueLanePileFlights("you-support", myBoardCardsToPiles.support);
			queueLanePileFlights("ai-field", enemyBoardCardsToPiles.field);
			queueLanePileFlights("ai-support", enemyBoardCardsToPiles.support);
			const myShadowPenalty = hasShadowPenaltyForPlayer(my, currentMyLeader, currentMyEnv, enemyEnv);
			const enemyShadowPenalty = hasShadowPenaltyForPlayer(enemy, currentEnemyLeader, enemyEnv, currentMyEnv);
			const myTurn = !isSpectator && String(state?.game?.turnSlot || "") === slot;
			isMatchFinished = String(state?.phase || "IN_MATCH") === "FINISHED";
			const phase = String(state?.game?.phase || "");
			const activeTurnSlot = String(state?.game?.turnSlot || "");
			const showTurnGlow = !isMatchFinished && String(state?.phase || "IN_MATCH") === "IN_MATCH" && phase !== "MULLIGAN" && (activeTurnSlot === "p1" || activeTurnSlot === "p2");
			document.getElementById("youArena")?.classList.toggle("is-active-turn", showTurnGlow && activeTurnSlot === slot);
			document.getElementById("opArena")?.classList.toggle("is-active-turn", showTurnGlow && activeTurnSlot !== slot);
			if (phase !== currentPhase) {
				resetBoardAttackSelection();
				cancelBoardAttackSelection();
				animatePhaseChange(phase);
			}
			const mulliganOrigins = !isSpectator && currentPhase === "MULLIGAN" && phase !== "MULLIGAN"
				? captureMulliganOrigins()
				: null;
			isMyTurn = myTurn;
			currentPhase = phase;
			syncInitiativeUi(state);
			syncMulliganUi(state, hand);
			applyArenaPlaymats();
			updateArenaTurnPriority(myTurn);
			if (!myTurn || phase !== "COMBAT") {
				resetBoardAttackSelection();
				cancelBoardAttackSelection();
			}
			renderFragments("you-fragsDock", my?.fragments, my?.fragmentMax, getFragImage(my), myShadowPenalty);
			renderFragments("ai-fragsDock", enemy?.fragments, enemy?.fragmentMax, getFragImage(enemy), enemyShadowPenalty);
			renderLeaderSlot("you-leader", String(my?.leaderId || ""), Number(my?.hp ?? 0));
			renderLeaderSlot("ai-leader", String(enemy?.leaderId || ""), Number(enemy?.hp ?? 0));
			const myLeaderSlot = document.getElementById("you-leader");
			if (myLeaderSlot) myLeaderSlot.onclick = null;
			syncEnemyLeaderCombatTargetState();
			renderEnvSlot("you-env", currentMyEnv, true);
			renderEnvSlot("ai-env", enemyEnv, false);
			renderPileCounts("you", my);
			renderPileCounts("ai", enemy);
			const pileModal = document.getElementById("pileModal") as HTMLElement | null;
			if (pileModal && pileModal.style.display === "flex") renderPileModal();
			renderSideHand("aiHand", Array.from({ length: enemyHandCount }, (_, index) => `opp-${index}`), false);
			if (selectedHandCardId && !hand.includes(selectedHandCardId)) selectedHandCardId = null;
			if (selectedAttackerPos !== null && (selectedAttackerPos < 0 || selectedAttackerPos >= myField.length)) selectedAttackerPos = null;
			if (selectedTargetType === "ally" && (selectedTargetPos === null || selectedTargetPos >= enemyField.length)) {
				selectedTargetType = "leader";
				selectedTargetPos = null;
				if (view.selectedTargetEl) view.selectedTargetEl.textContent = "Líder inimigo";
			}
			renderHand(hand);
			if (mulliganOrigins) triggerMulliganSwapIfNeeded(mulliganOrigins, hand);
			else animateGameplayDeckDraws(previousPhase, phase, previousMyHand, hand, previousMyDeckLen, currentMyDeck.length, previousEnemyHand.length, enemyHandCount, previousEnemyDeckLen, currentEnemyDeck.length);
			renderMyField(myField, myFieldHp);
			renderMySupport(mySupport);
			renderEnemyField(enemyField, enemyFieldHp);
			renderEnemySupport(enemySupport);
			refreshFieldChoice();
			animateVisibleHandTransfers(myHandTransferSnapshots, "you", previousMyHand, hand, previousMyField, myField, previousMySupport, mySupport, previousMyEnv, currentMyEnv, previousMyGrave, currentMyGrave, previousMyBanished, currentMyBanished);
			animateHiddenHandTransfers(enemyHandTransferSnapshots, "ai", previousEnemyHand, previousHandCards.aiHand, previousEnemyField, enemyField, previousEnemySupport, enemySupport, previousEnemyEnv, enemyEnv, previousEnemyGrave, currentEnemyGrave, previousEnemyBanished, currentEnemyBanished);
			animateBoardPileTransfers(boardTransferSnapshots, "you-field", "you-support", previousMyField, myField, previousMySupport, mySupport, previousMyGrave, currentMyGrave, previousMyBanished, currentMyBanished, document.querySelector("#you-grave > .deckVisualCard:last-of-type") || document.getElementById("you-grave"), document.querySelector("#you-banished > .deckVisualCard:last-of-type") || document.getElementById("you-banished"));
			animateBoardPileTransfers(boardTransferSnapshots, "ai-field", "ai-support", previousEnemyField, enemyField, previousEnemySupport, enemySupport, previousEnemyGrave, currentEnemyGrave, previousEnemyBanished, currentEnemyBanished, document.querySelector("#ai-grave > .deckVisualCard:last-of-type") || document.getElementById("ai-grave"), document.querySelector("#ai-banished > .deckVisualCard:last-of-type") || document.getElementById("ai-banished"));
			animateFieldDamage("you", previousMyField, myField, previousMyFieldHp, myFieldHp);
			animateFieldDamage("ai", previousEnemyField, enemyField, previousEnemyFieldHp, enemyFieldHp);
			animateLeaderDamage("you-leader", previousMyLeader, currentMyLeader, previousMyLeaderHp, currentMyLeaderHp);
			animateLeaderDamage("ai-leader", previousEnemyLeader, currentEnemyLeader, previousEnemyLeaderHp, currentEnemyLeaderHp);
			setInspector(hoveredInspectorView || selectedInspectorView || (selectedHandCardId ? { cardId: selectedHandCardId, side: "you", lane: "hand" } : null));
			if (view.btnPlay) view.btnPlay.disabled = isSpectator || !(myTurn && phase === "PREP" && !!selectedHandCardId);
			if (view.btnLeaderPower) {
				const showLeaderPower = hasManualLeaderPower(currentMyLeader);
				const leaderPowerReady = showLeaderPower && canUseLeaderPower();
				view.btnLeaderPower.style.display = !isSpectator && showLeaderPower ? "" : "none";
				view.btnLeaderPower.disabled = !leaderPowerReady;
				view.btnLeaderPower.classList.toggle("is-ready", leaderPowerReady);
			}
			if (view.btnAttack) view.btnAttack.disabled = isSpectator || !(myTurn && phase === "COMBAT" && selectedAttackerPos !== null);
			if (view.btnTargetLeader) view.btnTargetLeader.disabled = isSpectator || !(myTurn && phase === "COMBAT");
			if (view.btnNextPhase) view.btnNextPhase.disabled = isSpectator || !myTurn || phase === "MULLIGAN";
			if (view.btnEndTurn) view.btnEndTurn.disabled = isSpectator || !(myTurn && phase === "END");
		}
	});
}

function animatePhaseChange(phase: string) {
	animateEl(document.getElementById("phaseBar"), "anim-phase");
	animateEl(view.turnPhaseEl, "anim-phase");
	animateEl(document.querySelector(`.phaseItem[data-phase="${phase}"]`), "anim-phase");
}

function clearAttackTargetHover(el: HTMLElement | null) {
	const cleanup = (el as (HTMLElement & { __attackHoverCleanup?: (() => void) | null }) | null)?.__attackHoverCleanup;
	if (cleanup) cleanup();
	if (el) (el as HTMLElement & { __attackHoverCleanup?: (() => void) | null }).__attackHoverCleanup = null;
}

function spawnDeathGhost(slotEl: HTMLElement, sourceCard: HTMLElement) {
	const ghost = sourceCard.cloneNode(true) as HTMLElement;
	ghost.style.position = "absolute";
	ghost.style.inset = "0";
	ghost.style.width = "100%";
	ghost.style.height = "100%";
	ghost.style.margin = "0";
	ghost.style.pointerEvents = "none";
	ghost.style.zIndex = "4";
	ghost.classList.remove("can-attack", "just-untapped", "tapped");
	slotEl.appendChild(ghost);
	animateEl(ghost, "anim-death");
	ghost.addEventListener("animationend", () => ghost.remove(), { once: true });
	window.setTimeout(() => ghost.remove(), 1600);
}

function animateFieldDamage(side: BattleSide, previousCards: string[], nextCards: string[], previousHp: number[], nextHp: number[]) {
	for (let index = 0; index < nextCards.length; index += 1) {
		if (!nextCards[index] || previousCards[index] !== nextCards[index]) continue;
		const prev = Number(previousHp[index] ?? 0);
		const next = Number(nextHp[index] ?? 0);
		if (!(next < prev)) continue;
		animateEl(document.querySelector(`#${side}-ally-${index} > .card`), "anim-damage");
	}
}

function animateLeaderDamage(slotId: "you-leader" | "ai-leader", previousLeaderId: string, nextLeaderId: string, previousHp: number, nextHp: number) {
	if (!previousLeaderId || previousLeaderId !== nextLeaderId) return;
	if (!(Number(nextHp) < Number(previousHp))) return;
	animateEl(document.querySelector(`#${slotId} > .card`), "anim-damage");
}

function renderHand(hand: string[]) {
	if (isSpectator) {
		renderButtonRow("hand", [], null, "", () => undefined);
		renderSideHand("youHand", Array.from({ length: hand.length }, (_, index) => `spectator-${index}`), false);
		return;
	}
	renderButtonRow("hand", hand.map((c) => `${c} (Custo 1)`), hand.findIndex((c) => c === selectedHandCardId), "outline:2px solid #f8d46d;", (index) => {
		selectedHandCardId = hand[index] || null;
		if (view.selectedCardEl) view.selectedCardEl.textContent = selectedHandCardId || "—";
	});
	renderSideHand("youHand", hand, true);
}

function renderMyField(field: string[], hpValues: number[]) {
	renderButtonRow("myField", field.map((c, i) => `[${i}] ${c} (ATK 1)`), selectedAttackerPos, "outline:2px solid #2dd4bf;", (index) => {
		if (canActivateFieldEffect(index)) return requestFieldActivation(index);
		if (isMyTurn && currentPhase === "COMBAT") {
			beginBoardAttackFrom(index);
			return;
		}
			setInspector(field[index] ? { cardId: field[index], side: "you", lane: "field", index } : null);
	});
	renderLane("you-field", field, selectedAttackerPos, (index) => {
		if (canActivateFieldEffect(index)) return requestFieldActivation(index);
		if (isMyTurn && currentPhase === "COMBAT") {
			beginBoardAttackFrom(index);
			return;
		}
			setInspector(field[index] ? { cardId: field[index], side: "you", lane: "field", index } : null);
	}, hpValues);
}

function renderEnemyField(field: string[], hpValues: number[]) {
	const active = selectedTargetType === "ally" ? selectedTargetPos : null;
	renderButtonRow("enemyField", field.map((c, i) => `[${i}] ${c}`), active ?? null, "outline:2px solid #f87171;", (index) => {
		if (isMyTurn && currentPhase === "COMBAT" && selectedAttackerPos !== null) {
			resolveSelectedBoardAttack({ type: "ally", side: "ai", index });
			return;
		}
		setInspector(field[index] ? { cardId: field[index], side: "ai", lane: "field", index } : null);
	});
	renderLane("ai-field", field, active ?? null, (index) => {
		if (isMyTurn && currentPhase === "COMBAT" && selectedAttackerPos !== null) {
			resolveSelectedBoardAttack({ type: "ally", side: "ai", index });
			return;
		}
		setInspector(field[index] ? { cardId: field[index], side: "ai", lane: "field", index } : null);
	}, hpValues);
}

function renderMySupport(support: string[]) {
	renderLane("you-support", support, null);
	layoutEquipment("you", support, currentMySupportAttach, (cardId) => getCardKind(cardId) === "equip");
}

function renderEnemySupport(support: string[]) {
	renderLane("ai-support", support, null);
	layoutEquipment("ai", support, currentEnemySupportAttach, (cardId) => getCardKind(cardId) === "equip");
}

async function joinMatch() {
	if (isJoining || !view.endpointEl || !view.roomIdEl) return;
	const targetRoomId = view.roomIdEl.value.trim();
	const joinToken = new URLSearchParams(window.location.search).get("joinToken")?.trim() || "";
	const wantsSpectator = new URLSearchParams(window.location.search).get("spectator") === "1";
	if (!targetRoomId) return log("ERROR", { text: "Informe roomId da partida." });
	if (!wantsSpectator && !joinToken) return log("ERROR", { text: "Token da partida ausente. Entre novamente pelo lobby." });

	isJoining = true;
	try {
		const endpoint = view.endpointEl.value.trim();
		client = await connectClient(endpoint);
		isSpectator = wantsSpectator;
		spectatorMatchRoomId = wantsSpectator ? targetRoomId : null;
		clearSpectatorReconnectTimer();
		if (isSpectator && !slot) slot = "p1";
		const targetJoinRoomId = wantsSpectator ? await resolveSpectatorRoomId(endpoint, targetRoomId) : targetRoomId;
		room = await joinMatchById(client, targetJoinRoomId, wantsSpectator ? {} : { joinToken });
		roomId = room.id;
		selfSessionId = typeof room?.sessionId === "string" ? room.sessionId : selfSessionId;
		captureMatchReconnectionToken(room);
		clearMatchReconnectTimer();
		matchReconnectAttempts = 0;
		bindFieldActivationMessages(room);
		const displayName = getDisplayName();
		if (displayName && !isSpectator) {
			room.send("set_name", { name: displayName, avatarId: getAvatarId() });
		}
		bindMatchHandlers(room, {
			presentation: combatPresentation,
			onAssignSlot: (msg) => {
				isSpectator = msg?.spectator === true || isSpectator;
				slot = isSpectator ? "p1" : (msg?.slot || null);
				selfSessionId = typeof msg?.sessionId === "string" ? msg.sessionId : null;
				log("ASSIGN_SLOT", msg);
			},
			onCardPlayed: (msg) => {
				diaryCardPlayed(msg);
				flashPlayedCard(msg);
				const side = sideFromServerSlot((msg?.slot || "") as "p1" | "p2");
				if (!side) return;
				if (String(msg?.lane || "") !== "field") return;
				const targetPos = Number(msg?.targetPos);
				if (!Number.isInteger(targetPos) || targetPos < 0) return;
				if (msg?.canAttackThisTurn === true) summonedBySide[side].delete(targetPos);
				else summonedBySide[side].add(targetPos);
			},
			onEffectChoice: (msg) => {
				if (!isSpectator) showEffectChoiceModal(msg);
			},
			onRevealTopCard: (msg) => {
				if (!isSpectator) showRevealCardModal(msg);
			},
			onHandAddition: msg => showRevealCardModal(msg, true),
			onOpponentReconnecting: showOpponentReconnecting,
			onOpponentReconnected: showOpponentReconnected,
			onError: (msg) => log("ERROR", msg),
			onLeave: (code) => {
				hideCardChoiceModal(false);
				hideChoiceWaitingModal();
				if (isSpectator) {
					scheduleSpectatorReconnect(code);
					return;
				}
				scheduleMatchReconnect(code);
			},
			onLog: (name, msg) => {
				handleDeckLogEvent(name, msg);
			if (name === "ATTACK_RESOLVED") diaryAttackResolved(msg);
				else if (name === "TURN_START") diaryTurnStart(msg);
				else if (name === "EFFECT") diaryEffect(msg);
				else if (name === "CHOICE_WAITING") {
					if (!isSpectator) {
						showChoiceWaitingModal(msg);
						logText(`⏳ Seu oponente está escolhendo: ${String(msg?.title || "uma opção")}.`);
					}
				}
				else if (name === "CHOICE_WAITING_END") {
					if (!isSpectator) hideChoiceWaitingModal();
				}
				else if (name === "MATCH_ENDED") {
					const winner = ownerLabel(String(msg?.winner || ""));
					logText(`🏁 Partida encerrada. Vencedor: ${winner}.`);
					isMatchFinished = true;
					hideCardChoiceModal(false);
					hideChoiceWaitingModal();
					const seq = Number(msg?.seq ?? -1);
					if (seq !== lastMatchEndSeq) {
						lastMatchEndSeq = seq;
						const result = describeMatchEnded(msg);
						showVictory(result);
					}
				}
				if (name === "EFFECT") {
					const side = sideFromServerSlot((msg?.slot || "") as "p1" | "p2");
					const effect = String(msg?.effect || "").trim();
					if (side && ["valbrak_citizen_boost", "ademais_spider_burst", "leafae_vital_guard"].includes(effect)) {
						animateChosenPowerActivation(side);
					}
				}
				if (name === "TURN_START") {
					const side = sideFromServerSlot((msg?.turnSlot || "") as "p1" | "p2");
					if (side) {
						justUntappedBySide[side] = new Set(tappedBySide[side]);
						justUntappedLeaderBySide[side] = tappedLeaderBySide[side];
						tappedBySide[side].clear();
						tappedLeaderBySide[side] = false;
						untapPulseBySide[side] = true;
						setTimeout(() => {
							untapPulseBySide[side] = false;
							justUntappedBySide[side].clear();
							justUntappedLeaderBySide[side] = false;
						}, 260);
						summonedBySide[side].clear();
					playTurnSfx();
					showTurnBanner(side === "you", isSpectator ? `Turno de ${String(msg?.turnSlot || "") === "p2" ? publicPlayerNames.p2 : publicPlayerNames.p1}` : undefined);
					}
				}
				if (name === "ATTACK_RESOLVED") {
					const side = sideFromServerSlot((msg?.attackerSlot || "") as "p1" | "p2");
					const attackerPos = Number(msg?.attackerPos);
					if (!side) return;
					if (Number.isInteger(attackerPos) && attackerPos >= 0) tappedBySide[side].add(attackerPos);
					if (msg?.attackerLeader === true || msg?.attacker === "leader" || attackerPos === -1) tappedLeaderBySide[side] = true;
				}
			},
			onStateSync: function syncState(state) {
				if (!bypassFlashDefer && String(state?.phase || "") === "IN_MATCH" && isCardFlashActive()) {
					runAfterCardFlash(() => { bypassFlashDefer = true; try { syncState(state); } finally { bypassFlashDefer = false; } });
					return;
				}
				if (String(state?.phase || "") === "FINISHED") isMatchFinished = true;
				if (view.turnPhaseEl) view.turnPhaseEl.textContent = formatPhaseLabel(state?.game?.phase);
				if (view.roomIdViewEl) view.roomIdViewEl.textContent = roomId ?? "—";
				if (view.slotEl) view.slotEl.textContent = isSpectator ? "Espectador" : (slot ?? "—");
				if (view.turnEl) view.turnEl.textContent = String(state?.game?.turn ?? "—");
				if (view.turnSlotEl) view.turnSlotEl.textContent = String(state?.game?.turnSlot ?? "—");
				if (view.p1HpEl) view.p1HpEl.textContent = String(state?.game?.p1?.hp ?? "—");
				if (view.p2HpEl) view.p2HpEl.textContent = String(state?.game?.p2?.hp ?? "—");
				if (view.p1FragmentsEl) view.p1FragmentsEl.textContent = String(state?.game?.p1?.fragments ?? "—");
				if (view.p2FragmentsEl) view.p2FragmentsEl.textContent = String(state?.game?.p2?.fragments ?? "—");
				if (view.p1HandCountEl) view.p1HandCountEl.textContent = String(state?.game?.p1?.hand?.length ?? "—");
				if (view.p2HandCountEl) view.p2HandCountEl.textContent = String(state?.game?.p2?.hand?.length ?? "—");

				if (isSpectator && !slot) slot = "p1";
				if (!slot && !isSpectator) slot = inferSlotFromState(state);
				if (!slot) return;
				syncArenaPlayerNames(state);
				syncHandTitles(state);

				const previousMyField = currentMyField.slice();
				const previousMyFieldHp = currentMyFieldHp.slice();
				const previousMySupport = currentMySupport.slice();
				const previousMyEnv = currentMyEnv;
				const previousMyDeckLen = currentMyDeck.length;
				const previousEnemyDeckLen = currentEnemyDeck.length;
				const previousPhase = currentPhase;
				const previousMyGrave = currentMyGrave.slice();
				const previousMyBanished = currentMyBanished.slice();
				const previousMyHand = previousHandCards.youHand.slice();
				let myHandTransferSnapshots = new Map<string, HandTransferSnapshot[]>();
				const previousEnemyHand = previousHandCards.aiHand.slice();
				let enemyHandTransferSnapshots = new Map<string, HandTransferSnapshot[]>();
				const previousEnemyField = currentEnemyField.slice();
				const previousEnemyFieldHp = currentEnemyFieldHp.slice();
				const previousEnemySupport = currentEnemySupport.slice();
				const previousEnemyEnv = currentEnemyEnv;
				const previousEnemyGrave = currentEnemyGrave.slice();
				const previousEnemyBanished = currentEnemyBanished.slice();
				let boardTransferSnapshots = new Map<string, LaneTransferSnapshot[]>();
				const previousMyLeader = currentMyLeader;
				const previousMyLeaderHp = currentMyLeaderHp;
				const previousEnemyLeader = currentEnemyLeader;
				const previousEnemyLeaderHp = currentEnemyLeaderHp;

				const my = slot === "p1" ? state?.game?.p1 : state?.game?.p2;
				const enemy = slot === "p1" ? state?.game?.p2 : state?.game?.p1;
				currentMyFragments = Number(my?.fragments ?? 0);
				currentEnemyFragments = Number(enemy?.fragments ?? 0);
				syncTurnCounts(Number(state?.game?.turn ?? 0), state?.game?.starterSlot);
				const hand = asStringArray(my?.hand);
				currentMyHand = hand.slice();
				currentMyDeck = asStringArray(my?.deck);
				currentMyGrave = asStringArray(my?.grave);
				currentMyBanished = asStringArray((my as any)?.banished || (my as any)?.ban);
				const myField = asStringArray(my?.field);
				const myFieldHp = asNumberArray(my?.fieldHp);
				const myFieldAtkTemp = asNumberArray((my as any)?.fieldAtkTemp);
				const myFieldAtkPerm = asNumberArray((my as any)?.fieldAtkPerm);
				const myFieldAcPerm = asNumberArray((my as any)?.fieldAcPerm);
				const myFieldBlessing = asNumberArray((my as any)?.fieldBlessing);
				const myFieldBlood = asNumberArray((my as any)?.fieldBloodMarks);
				const myFieldVital = asNumberArray((my as any)?.fieldVitalMarks);
				const myFieldTapped = asBoolArray((my as any)?.fieldTapped);
				tappedBySide.you.clear();
				for (let i = 0; i < myFieldTapped.length; i += 1) if (myFieldTapped[i]) tappedBySide.you.add(i);
				currentMyField = myField;
				currentMyFieldHp = myFieldHp;
				currentMyFieldAtkTemp = myFieldAtkTemp;
				currentMyFieldAtkPerm = myFieldAtkPerm;
				currentMyFieldAcPerm = myFieldAcPerm;
				currentMyFieldBlessing = myFieldBlessing;
				currentMyFieldBloodMarks = myFieldBlood;
				currentMyFieldVitalMarks = myFieldVital;
				const mySupport = asStringArray(my?.support);
				currentMySupport = mySupport;
				currentMySupportAttach = asNumberArray((my as any)?.supportAttachTo);
				currentMySupportCounters = asNumberArray((my as any)?.supportCounters);
				currentMyEnv = String(my?.env || "") || null;
				currentMyLeader = String(my?.leaderId || "");
				currentMySleeve = String((my as any)?.sleeveId || "");
				currentMyPlaymat = String((my as any)?.playmatId || "");
				currentMyLeaderHp = Number(my?.hp ?? 0);
				currentMyLeaderTapped = !!(my as any)?.leaderTapped;
				currentMyLeaderBlessing = Number((my as any)?.leaderBlessing || 0);
				currentMyLeaderVitalMarks = Number((my as any)?.leaderVitalMarks || 0);
				currentMyLeaderSpiderMarks = Number((my as any)?.leaderSpiderMarks || 0);
				const enemyField = asStringArray(enemy?.field);
				currentEnemyDeck = asStringArray(enemy?.deck);
				currentEnemyGrave = asStringArray(enemy?.grave);
				currentEnemyBanished = asStringArray((enemy as any)?.banished || (enemy as any)?.ban);
				const enemyFieldHp = asNumberArray(enemy?.fieldHp);
				const enemyFieldAtkTemp = asNumberArray((enemy as any)?.fieldAtkTemp);
				const enemyFieldAtkPerm = asNumberArray((enemy as any)?.fieldAtkPerm);
				const enemyFieldAcPerm = asNumberArray((enemy as any)?.fieldAcPerm);
				const enemyFieldBlessing = asNumberArray((enemy as any)?.fieldBlessing);
				const enemyFieldBlood = asNumberArray((enemy as any)?.fieldBloodMarks);
				const enemyFieldVital = asNumberArray((enemy as any)?.fieldVitalMarks);
				const enemyFieldTapped = asBoolArray((enemy as any)?.fieldTapped);
				tappedBySide.ai.clear();
				for (let i = 0; i < enemyFieldTapped.length; i += 1) if (enemyFieldTapped[i]) tappedBySide.ai.add(i);
				currentEnemyField = enemyField;
				currentEnemyFieldHp = enemyFieldHp;
				currentEnemyFieldAtkTemp = enemyFieldAtkTemp;
				currentEnemyFieldAtkPerm = enemyFieldAtkPerm;
				currentEnemyFieldAcPerm = enemyFieldAcPerm;
				currentEnemyFieldBlessing = enemyFieldBlessing;
				currentEnemyFieldBloodMarks = enemyFieldBlood;
				currentEnemyFieldVitalMarks = enemyFieldVital;
				const enemySupport = asStringArray(enemy?.support);
				currentEnemySupport = enemySupport;
				currentEnemySupportAttach = asNumberArray((enemy as any)?.supportAttachTo);
				currentEnemySupportCounters = asNumberArray((enemy as any)?.supportCounters);
				const enemyEnv = String(enemy?.env || "") || null;
				currentEnemyEnv = enemyEnv;
				currentEnemySleeve = String((enemy as any)?.sleeveId || "");
				currentEnemyPlaymat = String((enemy as any)?.playmatId || "");
				currentEnemyLeader = String(enemy?.leaderId || "");
				currentEnemyLeaderHp = Number(enemy?.hp ?? 0);
				currentEnemyLeaderTapped = !!(enemy as any)?.leaderTapped;
				currentEnemyLeaderBlessing = Number((enemy as any)?.leaderBlessing || 0);
				currentEnemyLeaderVitalMarks = Number((enemy as any)?.leaderVitalMarks || 0);
				currentEnemyLeaderSpiderMarks = Number((enemy as any)?.leaderSpiderMarks || 0);
				const myHandChanged = !sameStringArray(previousMyHand, hand);
				const enemyHandCount = Number(enemy?.hand?.length ?? 0);
				const enemyHandChanged = previousEnemyHand.length !== enemyHandCount;
				const myBoardChanged = !sameStringArray(previousMyField, myField) || !sameStringArray(previousMySupport, mySupport) || !sameStringArray(previousMyGrave, currentMyGrave) || !sameStringArray(previousMyBanished, currentMyBanished);
				const enemyBoardChanged = !sameStringArray(previousEnemyField, enemyField) || !sameStringArray(previousEnemySupport, enemySupport) || !sameStringArray(previousEnemyGrave, currentEnemyGrave) || !sameStringArray(previousEnemyBanished, currentEnemyBanished);
				if (myHandChanged) myHandTransferSnapshots = captureHandTransferSnapshots("youHand");
				if (enemyHandChanged) enemyHandTransferSnapshots = captureHandTransferSnapshots("aiHand");
				if (myBoardChanged || enemyBoardChanged) boardTransferSnapshots = captureLaneTransferSnapshots(["you-field", "you-support", "ai-field", "ai-support"]);
				const myBoardCardsToPiles = getBoardCardsMovingToPiles(
					previousMyField,
					myField,
					previousMySupport,
					mySupport,
					previousMyGrave,
					currentMyGrave,
					previousMyBanished,
					currentMyBanished
				);
				const enemyBoardCardsToPiles = getBoardCardsMovingToPiles(
					previousEnemyField,
					enemyField,
					previousEnemySupport,
					enemySupport,
					previousEnemyGrave,
					currentEnemyGrave,
					previousEnemyBanished,
					currentEnemyBanished
				);
				queueLanePileFlights("you-field", myBoardCardsToPiles.field);
				queueLanePileFlights("you-support", myBoardCardsToPiles.support);
				queueLanePileFlights("ai-field", enemyBoardCardsToPiles.field);
				queueLanePileFlights("ai-support", enemyBoardCardsToPiles.support);
				const myShadowPenalty = hasShadowPenaltyForPlayer(my, currentMyLeader, currentMyEnv, enemyEnv);
				const enemyShadowPenalty = hasShadowPenaltyForPlayer(enemy, currentEnemyLeader, enemyEnv, currentMyEnv);
				const myTurn = !isSpectator && String(state?.game?.turnSlot || "") === slot;
				isMatchFinished = String(state?.phase || "IN_MATCH") === "FINISHED";
				const phase = String(state?.game?.phase || "");
				const activeTurnSlot = String(state?.game?.turnSlot || "");
				const showTurnGlow = !isMatchFinished && String(state?.phase || "IN_MATCH") === "IN_MATCH" && phase !== "MULLIGAN" && (activeTurnSlot === "p1" || activeTurnSlot === "p2");
				document.getElementById("youArena")?.classList.toggle("is-active-turn", showTurnGlow && activeTurnSlot === slot);
				document.getElementById("opArena")?.classList.toggle("is-active-turn", showTurnGlow && activeTurnSlot !== slot);
				if (phase !== currentPhase) {
					resetBoardAttackSelection();
					cancelBoardAttackSelection();
					animatePhaseChange(phase);
				}
				const mulliganOrigins = !isSpectator && currentPhase === "MULLIGAN" && phase !== "MULLIGAN"
					? captureMulliganOrigins()
					: null;
				isMyTurn = myTurn;
				currentPhase = phase;
				syncInitiativeUi(state);
				syncMulliganUi(state, hand);
				applyArenaPlaymats();
				updateArenaTurnPriority(myTurn);
				if (!myTurn || phase !== "COMBAT") {
					resetBoardAttackSelection();
					cancelBoardAttackSelection();
				}
				renderFragments("you-fragsDock", my?.fragments, my?.fragmentMax, getFragImage(my), myShadowPenalty);
				renderFragments("ai-fragsDock", enemy?.fragments, enemy?.fragmentMax, getFragImage(enemy), enemyShadowPenalty);
				renderLeaderSlot("you-leader", String(my?.leaderId || ""), Number(my?.hp ?? 0));
				renderLeaderSlot("ai-leader", String(enemy?.leaderId || ""), Number(enemy?.hp ?? 0));
				const myLeaderSlot = document.getElementById("you-leader");
				if (myLeaderSlot) myLeaderSlot.onclick = null;
				const enemyLeaderSlot = document.getElementById("ai-leader");
				if (enemyLeaderSlot) {
					clearAttackTargetHover(enemyLeaderSlot as HTMLElement);
					enemyLeaderSlot.onclick = () => {
						if (!canSelectCombatTarget({ type: "leader", side: "ai" })) return;
						resolveSelectedBoardAttack({ type: "leader", side: "ai" });
					};
					if (canSelectCombatTarget({ type: "leader", side: "ai" })) {
						(enemyLeaderSlot as HTMLElement & { __attackHoverCleanup?: (() => void) | null }).__attackHoverCleanup = bindAttackTargetHover(enemyLeaderSlot);
					}
				}
				renderEnvSlot("you-env", currentMyEnv, true);
				renderEnvSlot("ai-env", enemyEnv, false);
				renderPileCounts("you", my);
				renderPileCounts("ai", enemy);
				const pileModal = document.getElementById("pileModal") as HTMLElement | null;
				if (pileModal && pileModal.style.display === "flex") renderPileModal();
				renderSideHand("aiHand", Array.from({ length: enemyHandCount }, (_, index) => `opp-${index}`), false);
				if (selectedHandCardId && !hand.includes(selectedHandCardId)) selectedHandCardId = null;
				if (selectedAttackerPos !== null && (selectedAttackerPos < 0 || selectedAttackerPos >= myField.length)) selectedAttackerPos = null;
				if (selectedTargetType === "ally" && (selectedTargetPos === null || selectedTargetPos >= enemyField.length)) {
					selectedTargetType = "leader";
					selectedTargetPos = null;
					if (view.selectedTargetEl) view.selectedTargetEl.textContent = "Líder inimigo";
				}
				renderHand(hand);
				if (mulliganOrigins) triggerMulliganSwapIfNeeded(mulliganOrigins, hand);
				else animateGameplayDeckDraws(previousPhase, phase, previousMyHand, hand, previousMyDeckLen, currentMyDeck.length, previousEnemyHand.length, enemyHandCount, previousEnemyDeckLen, currentEnemyDeck.length);
				renderMyField(myField, myFieldHp);
				renderMySupport(mySupport);
				renderEnemyField(enemyField, enemyFieldHp);
				renderEnemySupport(enemySupport);
				refreshFieldChoice();
				animateVisibleHandTransfers(
					myHandTransferSnapshots,
					"you",
					previousMyHand,
					hand,
					previousMyField,
					myField,
					previousMySupport,
					mySupport,
					previousMyEnv,
					currentMyEnv,
					previousMyGrave,
					currentMyGrave,
					previousMyBanished,
					currentMyBanished
				);
				animateHiddenHandTransfers(
					enemyHandTransferSnapshots,
					"ai",
					previousEnemyHand,
					previousHandCards.aiHand,
					previousEnemyField,
					enemyField,
					previousEnemySupport,
					enemySupport,
					previousEnemyEnv,
					enemyEnv,
					previousEnemyGrave,
					currentEnemyGrave,
					previousEnemyBanished,
					currentEnemyBanished
				);
				animateBoardPileTransfers(
					boardTransferSnapshots,
					"you-field",
					"you-support",
					previousMyField,
					myField,
					previousMySupport,
					mySupport,
					previousMyGrave,
					currentMyGrave,
					previousMyBanished,
					currentMyBanished,
					document.querySelector("#you-grave > .deckVisualCard:last-of-type") || document.getElementById("you-grave"),
					document.querySelector("#you-banished > .deckVisualCard:last-of-type") || document.getElementById("you-banished")
				);
				animateBoardPileTransfers(
					boardTransferSnapshots,
					"ai-field",
					"ai-support",
					previousEnemyField,
					enemyField,
					previousEnemySupport,
					enemySupport,
					previousEnemyGrave,
					currentEnemyGrave,
					previousEnemyBanished,
					currentEnemyBanished,
					document.querySelector("#ai-grave > .deckVisualCard:last-of-type") || document.getElementById("ai-grave"),
					document.querySelector("#ai-banished > .deckVisualCard:last-of-type") || document.getElementById("ai-banished")
				);
				animateFieldDamage("you", previousMyField, myField, previousMyFieldHp, myFieldHp);
				animateFieldDamage("ai", previousEnemyField, enemyField, previousEnemyFieldHp, enemyFieldHp);
				animateLeaderDamage("you-leader", previousMyLeader, currentMyLeader, previousMyLeaderHp, currentMyLeaderHp);
				animateLeaderDamage("ai-leader", previousEnemyLeader, currentEnemyLeader, previousEnemyLeaderHp, currentEnemyLeaderHp);
				setInspector(hoveredInspectorView || selectedInspectorView || (selectedHandCardId ? { cardId: selectedHandCardId, side: "you", lane: "hand" } : null));
				if (view.btnPlay) view.btnPlay.disabled = isSpectator || !(myTurn && phase === "PREP" && !!selectedHandCardId);
				if (view.btnLeaderPower) {
					const showLeaderPower = hasManualLeaderPower(currentMyLeader);
					const leaderPowerReady = showLeaderPower && canUseLeaderPower();
					view.btnLeaderPower.style.display = !isSpectator && showLeaderPower ? "" : "none";
					view.btnLeaderPower.disabled = !leaderPowerReady;
					view.btnLeaderPower.classList.toggle("is-ready", leaderPowerReady);
				}
				if (view.btnAttack) view.btnAttack.disabled = isSpectator || !(myTurn && phase === "COMBAT" && selectedAttackerPos !== null);
				if (view.btnTargetLeader) view.btnTargetLeader.disabled = isSpectator || !(myTurn && phase === "COMBAT");
				if (view.btnNextPhase) view.btnNextPhase.disabled = isSpectator || !myTurn || phase === "MULLIGAN";
				if (view.btnEndTurn) view.btnEndTurn.disabled = isSpectator || !(myTurn && phase === "END");
			}
		});
		log("JOINED", { roomId });
		if (isSpectator) {
			logText("Modo espectador ativo. Mãos e decks ficam ocultos; cemitério e banidas são públicos.");
		}
	} finally {
		isJoining = false;
	}
}

if (view.btnJoin) view.btnJoin.onclick = () => void joinMatch();
const initiativeRollButton = document.getElementById("initiativeRollButton") as HTMLButtonElement | null;
const initiativeStartFirstButton = document.getElementById("initiativeStartFirstButton") as HTMLButtonElement | null;
const initiativeStartSecondButton = document.getElementById("initiativeStartSecondButton") as HTMLButtonElement | null;
if (initiativeRollButton) initiativeRollButton.onclick = () => !isSpectator && room?.send("roll_initiative");
if (initiativeStartFirstButton) initiativeStartFirstButton.onclick = () => !isSpectator && room?.send("choose_starter", { starterSlot: slot });
if (initiativeStartSecondButton) initiativeStartSecondButton.onclick = () => !isSpectator && room?.send("choose_starter", { starterSlot: slot === "p1" ? "p2" : "p1" });
if (view.btnPlay) view.btnPlay.onclick = () => !isSpectator && selectedHandCardId && tryPlayCard(selectedHandCardId);
if (view.btnLeaderPower) view.btnLeaderPower.onclick = () => {
	if (isSpectator || fieldChoices.active) return;
	if (!canUseLeaderPower()) return;
	animateChosenPowerActivation("you");
	room?.send("leader_power");
};
if (view.btnAttack) view.btnAttack.onclick = () => {
	if (isSpectator || fieldChoices.active) return;
	if (!isMyTurn || currentPhase !== "COMBAT") return;
	if (selectedAttackerPos === null) return;
	if (selectedTargetType === "ally" && selectedTargetPos !== null) return resolveSelectedBoardAttack({ type: "ally", side: "ai", index: selectedTargetPos });
	resolveSelectedBoardAttack({ type: "leader", side: "ai" });
};
if (view.btnTargetLeader) view.btnTargetLeader.onclick = () => {
	if (isSpectator || fieldChoices.active) return;
	if (!isMyTurn || currentPhase !== "COMBAT") return;
	selectedTargetType = "leader";
	selectedTargetPos = null;
	if (view.selectedTargetEl) view.selectedTargetEl.textContent = "Líder inimigo";
};
const attackConfirmEls = getAttackConfirmEls();
if (attackConfirmEls.btnNo) attackConfirmEls.btnNo.onclick = hideAttackConfirmModal;
if (attackConfirmEls.btnYes) attackConfirmEls.btnYes.onclick = confirmPendingBoardAttack;
if (attackConfirmEls.modal) {
	attackConfirmEls.modal.addEventListener("click", (event) => {
		if (event.target === attackConfirmEls.modal) hideAttackConfirmModal();
	});
}
if (view.btnNextPhase) view.btnNextPhase.onclick = () => !isSpectator && !fieldChoices.active && room?.send("next_phase");
if (view.btnEndTurn) view.btnEndTurn.onclick = () => !isSpectator && !fieldChoices.active && room?.send("end_turn");
if (view.btnConcede) view.btnConcede.onclick = () => {
	if (isSpectator || isMatchFinished || !room) return;
	const activeRoom = room;
	requestMatchNotice("concede", () => {
		if (!isSpectator && !isMatchFinished && room === activeRoom) activeRoom.send("concede");
	});
};
if (view.btnBackLobby) view.btnBackLobby.onclick = () => {
	if (!room || isMatchFinished || isSpectator) return goLobby();
	requestMatchNotice("leave", goLobby);
};

const matchNoticeDialog = document.getElementById("matchNoticeDialog") as HTMLDialogElement | null;
if (matchNoticeDialog) matchNoticeDialog.addEventListener("keydown", (event) => {
	event.stopPropagation();
	if (event.key === "Escape") {
		event.preventDefault();
		matchNoticeDialog.close("cancel");
	}
});

const logModal = document.getElementById("logModal") as HTMLElement | null;
const btnOpenLog = document.getElementById("btnOpenLog") as HTMLButtonElement | null;
const btnCloseLogModal = document.getElementById("btnCloseLogModal") as HTMLButtonElement | null;

function hideLogModal() {
	if (!logModal) return;
	logModal.style.display = "none";
}

function showLogModal() {
	if (!logModal) return;
	logModal.style.display = "flex";
}

if (btnOpenLog) btnOpenLog.onclick = showLogModal;
if (btnCloseLogModal) btnCloseLogModal.onclick = hideLogModal;
if (logModal) {
	logModal.addEventListener("click", (event) => {
		if (event.target === logModal) hideLogModal();
	});
}
window.addEventListener("keydown", (event) => {
	if (event.key === "Escape") hideLogModal();
});

(window as any).hideCardChoice = () => hideCardChoiceModal(true);
(window as any).minimizeCardChoice = () => minimizeCardChoiceModal();
(window as any).hidePile = () => hidePile();
(window as any).submitMulligan = () => submitMulliganSelection();
(window as any).hideVictory = hideVictory;

const cardChoiceRestoreButton = document.getElementById("cardChoiceRestoreButton") as HTMLButtonElement | null;
if (cardChoiceRestoreButton) cardChoiceRestoreButton.onclick = () => restoreCardChoiceModal();
bindPileSlots();

const params = new URLSearchParams(window.location.search);
if (view.endpointEl) view.endpointEl.value = resolveServerEndpoint(window.location.search);
if (view.roomIdEl) view.roomIdEl.value = params.get("roomId")?.trim() || "";
if (view.roomIdEl?.value) void joinMatch();
