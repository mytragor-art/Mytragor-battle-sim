(function (global) {
	"use strict";

	const { getFragmentCurve, getDeckPower } = global.MytragorDeckShared;

	function renderFragmentCurve(cardNames) {
		const curve = getFragmentCurve(cardNames);
		const bars = document.getElementById("fragmentCurveBars");
		bars.replaceChildren();
		document.getElementById("fragmentCurveAverage").textContent = curve.average == null
			? "—" : curve.average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
		const maximum = Math.max(1, ...curve.counts);
		curve.counts.forEach((count, index) => {
			const cost = index === 7 ? "7+" : String(index);
			const label = `${index === 7 ? "7 ou mais" : cost} Fragmentos: ${count} carta${count === 1 ? "" : "s"}`;
			const bin = document.createElement("li");
			bin.className = "fragmentCurveBin";
			bin.setAttribute("aria-label", label);
			bin.title = label;
			const amount = document.createElement("span");
			amount.className = "fragmentCurveCount";
			amount.textContent = String(count);
			const track = document.createElement("div");
			track.className = "fragmentCurveTrack";
			const fill = document.createElement("div");
			fill.className = "fragmentCurveFill";
			fill.style.setProperty("--curve-height", `${count / maximum * 100}%`);
			track.appendChild(fill);
			const tick = document.createElement("span");
			tick.className = "fragmentCurveCost";
			tick.textContent = cost;
			for (const element of [amount, track, tick]) element.setAttribute("aria-hidden", "true");
			bin.append(amount, track, tick);
			bars.appendChild(bin);
		});
		const note = document.getElementById("fragmentCurveNote");
		note.classList.toggle("fragmentCurveWarning", curve.unavailable.length > 0);
		note.textContent = curve.total
			? `Custo em Fragmentos · ${curve.total} cartas, contando cada cópia.`
			: "Nenhuma carta com custo disponível neste baralho.";
		if (curve.unavailable.length) {
			note.textContent += ` ${curve.unavailable.length} carta(s) sem custo reconhecido, fora do cálculo.`;
			console.warn("Curva de Fragmentos: cartas sem custo reconhecido", curve.unavailable);
		}
	}

	function renderPowerChart(cardNames) {
		const power = getDeckPower(cardNames);
		const maximum = Math.max(1, power.attack, power.resistance);
		document.getElementById("powerAttackTotal").textContent = String(power.attack);
		document.getElementById("powerResistanceTotal").textContent = String(power.resistance);
		document.getElementById("powerAttackFill").style.setProperty("--power-height", `${power.attack / maximum * 100}%`);
		document.getElementById("powerResistanceFill").style.setProperty("--power-height", `${power.resistance / maximum * 100}%`);
		document.getElementById("powerChartPlot").setAttribute("aria-label",
			`Ataque total: ${power.attack}, acima do eixo. Resistência total: ${power.resistance}, abaixo do eixo.`);
		const note = document.getElementById("powerChartNote");
		note.classList.toggle("fragmentCurveWarning", power.unavailable.length > 0);
		note.textContent = `${power.total} Aliado${power.total === 1 ? "" : "s"} · atributos base, contando cópias. Sem Escolhido, bônus ou efeitos.`;
		if (power.unavailable.length) {
			note.textContent += ` ${power.unavailable.length} carta(s) sem atributos reconhecidos, fora do cálculo.`;
			console.warn("Gráfico de Poder: cartas sem atributos reconhecidos", power.unavailable);
		}
	}

	function render(cardNames) {
		renderFragmentCurve(cardNames);
		renderPowerChart(cardNames);
	}

	global.MytragorDeckCharts = { render, renderFragmentCurve, renderPowerChart };
})(window);
