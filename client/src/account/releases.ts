export type FeatureRelease = {
	feature_id: string;
	name: string;
	starts_at: string;
	public_enabled: boolean;
	enabled: boolean;
};

export class ReleaseGate {
	state: FeatureRelease | null = null;
	private generation = 0;
	private pending: Promise<void> | null = null;
	constructor(
		readonly load: () => Promise<unknown>,
		readonly changed: () => void
	) {}

	invalidate(): void {
		this.generation++;
		this.pending = null;
		this.state = null;
		this.changed();
	}

	refresh(): Promise<void> {
		if (this.pending) return this.pending;
		const pending = this.loadState(this.generation).finally(() => {
			if (this.pending === pending) this.pending = null;
		});
		this.pending = pending;
		return pending;
	}

	private async loadState(generation: number): Promise<void> {
		try {
			const rows = await this.load();
			if (generation !== this.generation) throw new Error("A conta mudou durante a consulta do lancamento.");
			if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Programacao de contas indisponivel.");
			const row = rows[0];
			if (!row || row.feature_id !== "accounts_and_decks" || typeof row.name !== "string"
				|| typeof row.starts_at !== "string" || !Number.isFinite(Date.parse(row.starts_at))
				|| typeof row.public_enabled !== "boolean" || typeof row.enabled !== "boolean"
				|| (row.public_enabled && !row.enabled)) throw new Error("Estado de lancamento invalido.");
			const state: FeatureRelease = {
				feature_id: row.feature_id, name: row.name, starts_at: row.starts_at,
				public_enabled: row.public_enabled, enabled: row.enabled
			};
			if (JSON.stringify(this.state) !== JSON.stringify(state)) {
				this.state = state;
				this.changed();
			}
		} catch (error) {
			if (generation === this.generation) this.invalidate();
			throw error;
		}
	}

	async require(): Promise<void> {
		await this.refresh();
		if (!this.state?.enabled) throw new Error("Contas e baralhos na nuvem ainda nao estao liberados. O modo visitante continua disponivel.");
	}
}
