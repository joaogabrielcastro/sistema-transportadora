import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decimalsFromStep,
  parseNumberInputEdit,
  parseNumberInputValue,
  formatNumberInputDisplay,
} from "./numberInput.js";

describe("decimalsFromStep", () => {
  it("inteiro quando step ausente ou inteiro", () => {
    assert.equal(decimalsFromStep(undefined), null);
    assert.equal(decimalsFromStep("1"), null);
    assert.equal(decimalsFromStep(1), null);
  });

  it("detecta casas a partir do step", () => {
    assert.equal(decimalsFromStep("0.01"), 2);
    assert.equal(decimalsFromStep("0.001"), 3);
    assert.equal(decimalsFromStep("any"), 6);
  });
});

describe("parseNumberInputValue", () => {
  it("inteiros com pontuação BR", () => {
    assert.equal(parseNumberInputValue("598.245"), "598245");
    assert.equal(parseNumberInputValue("1.234.567"), "1234567");
    assert.equal(parseNumberInputValue("598245"), "598245");
  });

  it("decimais com vírgula", () => {
    assert.equal(
      parseNumberInputValue("1.234,56", { maxDecimals: 2 }),
      "1234.56",
    );
    assert.equal(parseNumberInputValue("10,5", { maxDecimals: 2 }), "10.5");
    assert.equal(parseNumberInputValue("10,", { maxDecimals: 2 }), "10.");
  });

  it("vazio", () => {
    assert.equal(parseNumberInputValue(""), "");
    assert.equal(parseNumberInputValue("abc"), "");
  });
});

describe("formatNumberInputDisplay", () => {
  it("formata inteiros", () => {
    assert.equal(formatNumberInputDisplay(598245), "598.245");
    assert.equal(formatNumberInputDisplay("1000"), "1.000");
    assert.equal(formatNumberInputDisplay(""), "");
  });

  it("formata decimais", () => {
    assert.equal(
      formatNumberInputDisplay("1234.56", { maxDecimals: 2 }),
      "1.234,56",
    );
    assert.equal(
      formatNumberInputDisplay("10.", { maxDecimals: 2 }),
      "10,",
    );
  });

  it("useGrouping: false desliga o separador de milhar (default inalterado)", () => {
    assert.equal(
      formatNumberInputDisplay("1000000", { useGrouping: false }),
      "1000000",
    );
    assert.equal(
      formatNumberInputDisplay("1234567.89", {
        maxDecimals: 2,
        useGrouping: false,
      }),
      "1234567,89",
    );
    // sem a flag continua agrupando como antes
    assert.equal(formatNumberInputDisplay("1000000"), "1.000.000");
  });
});

describe("regressão: 'trava em 1,00' ao digitar valor grande (display -> reparse)", () => {
  // Reproduz a digitação real: o input mostra o DISPLAY e o usuário acrescenta
  // um caractere no fim a cada tecla. Com milhar aceso, o "." do display era
  // relido como decimal e o campo travava. Com useGrouping:false, não.
  const digitar = (keys, { maxDecimals, useGrouping }) => {
    let state = "";
    for (const k of keys) {
      const display = formatNumberInputDisplay(state, { maxDecimals, useGrouping });
      state = parseNumberInputValue(display + k, { maxDecimals });
    }
    return state;
  };

  it("com milhar (comportamento antigo) trava", () => {
    assert.equal(digitar("150000000".split(""), { maxDecimals: 2 }), "1.50");
  });

  it("com useGrouping:false o valor é digitado por inteiro", () => {
    assert.equal(
      digitar("150000000".split(""), { maxDecimals: 2, useGrouping: false }),
      "150000000",
    );
    assert.equal(
      digitar("1234567,89".split(""), { maxDecimals: 2, useGrouping: false }),
      "1234567.89",
    );
  });
});

describe("campo inteiro digitado dígito a dígito (km)", () => {
  // Regressão: com 0 casas, "6.578" exibido era relido como decimal e virava "6,".
  for (const maxDecimals of [null, 0]) {
    it(`mantém o número inteiro com maxDecimals=${maxDecimals}`, () => {
      let value = "";
      for (const ch of "658012") {
        const shown = formatNumberInputDisplay(value, { maxDecimals });
        value = parseNumberInputValue(shown + ch, { maxDecimals });
      }
      assert.equal(value, "658012");
      assert.equal(formatNumberInputDisplay(value, { maxDecimals }), "658.012");
    });
  }
});

/** Simula a digitação no campo: a cada tecla, o texto exibido vira o valor cru e volta a ser exibido. */
function digitar(teclas, maxDecimals, inicial = "") {
  let cru = inicial;
  for (const tecla of teclas) {
    const exibido = formatNumberInputDisplay(cru, { maxDecimals });
    cru = parseNumberInputEdit(exibido, exibido + tecla, { maxDecimals });
  }
  return { cru, exibido: formatNumberInputDisplay(cru, { maxDecimals }) };
}

function apagar(vezes, cruInicial, maxDecimals) {
  let cru = cruInicial;
  for (let i = 0; i < vezes; i += 1) {
    const exibido = formatNumberInputDisplay(cru, { maxDecimals });
    cru = parseNumberInputEdit(exibido, exibido.slice(0, -1), { maxDecimals });
  }
  return { cru, exibido: formatNumberInputDisplay(cru, { maxDecimals }) };
}

describe("digitação em campos com centavos (valor do frete)", () => {
  it("passa de 3 dígitos sem travar", () => {
    assert.deepEqual(digitar("22145", 2), { cru: "22145", exibido: "22.145" });
    assert.deepEqual(digitar("1234567", 2), { cru: "1234567", exibido: "1.234.567" });
  });
  it("vírgula decimal depois do milhar", () => {
    assert.deepEqual(digitar("12345,67", 2), { cru: "12345.67", exibido: "12.345,67" });
  });
  it("ponto digitado vira vírgula decimal", () => {
    assert.deepEqual(digitar("4960.5", 2), { cru: "4960.5", exibido: "4.960,5" });
  });
  it("limita as casas decimais e ignora segunda vírgula", () => {
    assert.deepEqual(digitar("10,999", 2), { cru: "10.99", exibido: "10,99" });
    assert.deepEqual(digitar("10,5,3", 2), { cru: "10.53", exibido: "10,53" });
  });
  it("vírgula no início vira 0,", () => {
    assert.deepEqual(digitar(",5", 2), { cru: "0.5", exibido: "0,5" });
  });
  it("apagar com backspace não transforma o milhar em decimal", () => {
    assert.deepEqual(apagar(1, "22145", 2), { cru: "2214", exibido: "2.214" });
    assert.deepEqual(apagar(2, "12345.67", 2), { cru: "12345.", exibido: "12.345," });
    assert.deepEqual(apagar(3, "12345.67", 2), { cru: "12345", exibido: "12.345" });
  });
  it("três casas (litros, peso) também passam do milhar", () => {
    assert.deepEqual(digitar("15234,125", 3), { cru: "15234.125", exibido: "15.234,125" });
  });
  it("inteiros (km) continuam iguais", () => {
    assert.deepEqual(digitar("285720", null), { cru: "285720", exibido: "285.720" });
  });
  it("colar um valor inteiro mantém a leitura de antes", () => {
    assert.equal(parseNumberInputEdit("", "1234.56", { maxDecimals: 2 }), "1234.56");
    assert.equal(parseNumberInputEdit("", "1.234,56", { maxDecimals: 2 }), "1234.56");
    assert.equal(parseNumberInputEdit("", "R$ 4.960,00", { maxDecimals: 2 }), "4960.00");
  });
});
