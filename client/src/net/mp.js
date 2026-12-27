import * as Colyseus from "colyseus.js";
import { accountAccessToken } from "../account/runtime";
export async function connectClient(endpoint) {
    const config = { endpoint };
    return new Colyseus.Client(config.endpoint);
}
export async function joinOrCreateLobby(client, roomId, forceCreate = false) {
    const auth = { accessToken: await accountAccessToken() };
    if (forceCreate)
        return client.create("lobby", auth);
    if (!roomId)
        return client.joinOrCreate("lobby", { queue: "public", ...auth });
    return client.joinById(roomId, auth);
}
export async function createPrivateLobby(client, privateCode) {
    return client.create("private_lobby", { queue: "private", privateCode, accessToken: await accountAccessToken() });
}
export async function joinPrivateLobby(client, privateCode) {
    return client.join("private_lobby", { queue: "private", privateCode, accessToken: await accountAccessToken() });
}
export async function joinOrCreateNamedRoom(client, roomName, roomId, forceCreate = false) {
    const auth = { accessToken: await accountAccessToken() };
    if (forceCreate || !roomId)
        return client.create(roomName, auth);
    return client.joinById(roomId, auth);
}
export async function joinMatchById(client, matchRoomId, options) {
    return client.joinById(matchRoomId, options);
}
export async function resolveSpectatorRoomId(endpoint, matchRoomId) {
    const normalizedEndpoint = String(endpoint || "").trim();
    const httpEndpoint = normalizedEndpoint.replace(/^ws/i, "http").replace(/\/+$/, "");
    const response = await fetch(`${httpEndpoint}/matches/${encodeURIComponent(matchRoomId)}/spectator`);
    if (!response.ok) {
        throw new Error(`spectator_room_lookup_failed:${response.status}`);
    }
    const payload = await response.json();
    const spectatorRoomId = String(payload?.spectatorRoomId || "").trim();
    if (!spectatorRoomId)
        throw new Error("spectator_room_lookup_empty");
    return spectatorRoomId;
}
export function bindLobbyHandlers(room, handlers) {
    room.onMessage("assign_slot", (msg) => handlers.onAssignSlot?.(msg));
    room.onMessage("lobby_state", (msg) => handlers.onLobbyState?.(msg));
    room.onMessage("start_match", (msg) => handlers.onStartMatch?.(msg));
    room.onMessage("error", (msg) => handlers.onError?.(msg));
    room.onLeave((code) => handlers.onLeave?.(code));
}
export function bindMatchHandlers(room, handlers) {
    for (const name of ["attack_declared", "attack_redirected", "attack_cancelled"]) {
        room.onMessage(name, (msg) => {
            handlers.presentation?.event(name, msg);
            handlers.onLog?.(name.toUpperCase(), msg);
        });
    }
    room.onMessage("assign_slot", (msg) => handlers.onAssignSlot?.(msg));
    room.onMessage("card_played", (msg) => handlers.onCardPlayed?.(msg));
    room.onMessage("phase_changed", (msg) => handlers.onLog?.("PHASE_CHANGED", msg));
    room.onMessage("turn_start", (msg) => handlers.onLog?.("TURN_START", msg));
    room.onMessage("mulligan_resolved", (msg) => handlers.onLog?.("MULLIGAN_RESOLVED", msg));
    room.onMessage("deck_action", (msg) => handlers.onLog?.("DECK_ACTION", msg));
    room.onMessage("attack_resolved", (msg) => {
        handlers.presentation?.event("attack_resolved", msg);
        handlers.onLog?.("ATTACK_RESOLVED", msg);
    });
    room.onMessage("match_ended", (msg) => {
        if (handlers.presentation)
            handlers.presentation.finish(() => handlers.onLog?.("MATCH_ENDED", msg));
        else
            handlers.onLog?.("MATCH_ENDED", msg);
    });
    room.onMessage("effect_log", (msg) => handlers.onLog?.("EFFECT", msg));
    room.onMessage("effect_choice_required", (msg) => {
        handlers.presentation?.reaction();
        handlers.onEffectChoice?.(msg);
    });
    room.onMessage("revealed_top_card", (msg) => handlers.onRevealTopCard?.(msg));
    room.onMessage("revealed_hand_addition", msg => handlers.onHandAddition?.(msg));
    room.onMessage("opponent_reconnecting", (msg) => handlers.onOpponentReconnecting?.(msg));
    room.onMessage("opponent_reconnected", (msg) => handlers.onOpponentReconnected?.(msg));
    room.onMessage("choice_waiting", (msg) => {
        handlers.presentation?.reaction();
        handlers.onLog?.("CHOICE_WAITING", msg);
    });
    room.onMessage("choice_waiting_end", (msg) => handlers.onLog?.("CHOICE_WAITING_END", msg));
    room.onMessage("error", (msg) => handlers.onError?.(msg));
    const sync = (state) => {
        if (handlers.presentation)
            handlers.presentation.sync(() => handlers.onStateSync?.(state), state?.publicAttack);
        else
            handlers.onStateSync?.(state);
    };
    room.onStateChange(sync);
    if ("state" in room && room.state)
        sync(room.state);
    room.onLeave((code) => {
        handlers.presentation?.reset();
        handlers.onLeave?.(code);
    });
}
