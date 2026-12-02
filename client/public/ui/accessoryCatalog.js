(function () {
	"use strict";
	window.MytragorAccessoryCatalog = [
		{
			key: "playmat",
			title: "Playmats",
			description: "Escolha a superfície visual usada na mesa durante a partida.",
			options: [
				{ value: "no-playmat", label: "Sem playmat", description: "" },
				{ value: "mytragor-classic", label: "Mytragor Clássico", description: "Usa o playmat padrão dourado do simulador.", thumb: "publicadas/assets/playmat/playmat-base.thumb.webp" },
				{ value: "playmat-executor", label: "Playmat Executor", description: "Usa o playmat Executor.", thumb: "publicadas/assets/acessorios/playmat/playmat executor.thumb.webp" },
				{ value: "playmat-leao-rei-sagrado", label: "Playmat Leao Rei Sagrado", description: "Usa o playmat Leao Rei Sagrado.", thumb: "publicadas/assets/acessorios/playmat/playmat leão rei sagrado.thumb.webp" },
				{ value: "playmat-livro-arcano", label: "Playmat Livro Arcano", description: "Usa o playmat Livro Arcano.", thumb: "publicadas/assets/acessorios/playmat/playmat livro arcano.thumb.webp" },
				{ value: "playmat-sede-de-vinganca", label: "Playmat Sede de Vinganca", description: "Usa o playmat Sede de Vinganca.", thumb: "publicadas/assets/acessorios/playmat/playmat sede de vingança.thumb.webp" }
			]
		},
		{
			key: "sleeve",
			title: "Sleeves",
			description: "Defina o estilo geral das costas e molduras das cartas.",
			options: [
				{ value: "no-sleeve", label: "Sem sleeve extra", description: "Mantém apenas a arte base das cartas.", thumb: "publicadas/ui/layout-background.ai.thumb.webp" },
				{ value: "sleeve-arcano", label: "Sleeve Arcano", description: "", thumb: "publicadas/assets/acessorios/sleeve/sleeve Arcano.thumb.webp" },
				{ value: "sleeve-marcial", label: "Sleeve Marcial", description: "", thumb: "publicadas/assets/acessorios/sleeve/sleeve Marcial.thumb.webp" },
				{ value: "sleeve-religioso", label: "Sleeve Religioso", description: "", thumb: "publicadas/assets/acessorios/sleeve/sleeve religioso.thumb.webp" },
				{ value: "sleeve-sombras", label: "Sleeve Sombras", description: "", thumb: "publicadas/assets/acessorios/sleeve/sleeve sombras.thumb.webp" }
			]
		}
	];
})();
