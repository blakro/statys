import { describe, expect, it } from "vitest";
import { correlationFigure } from "../figures";

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Contraste entre deux couleurs selon WCAG, de 1 à 21. */
function contrast(a: number[], b: number[]): number {
  const [light, dark] = [a, b]
    .map((color) => {
      const [r, g, b] = color.map((v) =>
        v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Une case de coefficient `r` : son fond et la couleur de son texte. */
function cell(r: number | null) {
  const { data } = correlationFigure("Corrélations", {
    variables: ["v"],
    matrix: [[r]],
    pvalues: [[null]],
  });
  const scale = (data[0].colorscale as [number, string][]).map(([at, hex]) => ({ at, rgb: rgb(hex) }));
  const position = ((r ?? 0) + 1) / 2;
  const i = position < 0.5 ? 0 : 1;
  const share = (position - scale[i].at) / (scale[i + 1].at - scale[i].at);
  return {
    background: scale[i].rgb.map((v, c) => v + (scale[i + 1].rgb[c] - v) * share),
    ink: rgb((data[1].textfont as { color: string[] }).color[0]),
    text: (data[1].text as string[])[0],
  };
}

describe("correlationFigure", () => {
  it("écrit chaque coefficient dans une couleur lisible sur sa case", () => {
    for (let r = -100; r <= 100; r++) {
      const { background, ink } = cell(r / 100);
      expect(contrast(background, ink), `r = ${r / 100}`).toBeGreaterThan(4.1);
    }
  });

  it("marque d'un tiret un coefficient non calculable", () => {
    expect(cell(null).text).toBe("—");
  });
});
