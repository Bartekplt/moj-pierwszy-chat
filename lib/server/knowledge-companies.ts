const companies = [
  { name: "Półka Klonu", alias: /^(?:polk[aei]|polce) klonu\b/ },
  { name: "Kwantowy Borsuk", alias: /^kwantow(?:y|ego|emu|ym) borsuk(?:a|owi|iem|u)?\b/ },
];

function normalize(text: string) {
  return text.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/ł/g, "l").replace(/[^a-z0-9]+/g, " ").trim();
}

function namedCompanies(text: string) {
  const words = normalize(text).split(" ");
  return companies.filter(({ alias }) => words.some((_, index) =>
    alias.test(words.slice(index, index + 2).join(" ")))).map(({ name }) => name);
}

function hasName(text: string, company: string) {
  const name = normalize(company);
  return Boolean(name && (" " + normalize(text) + " ").includes(" " + name + " "));
}

export function resolveKnowledgeCompany(
  userTurns: string[], requested?: string,
): { company?: string; ambiguous?: true; unconfirmed?: true } {
  const question = userTurns.at(-1) ?? "";
  const current = namedCompanies(question);
  if (current.length === 1) return { company: current[0] };

  const proposed = requested ? namedCompanies(requested)[0] ?? requested.trim() : undefined;
  if (current.length > 1) {
    const direct = [...new Set([...normalize(question).matchAll(/\b(?:w|we|u|dla) (?:(?:firmie|firmy|sklepie|sklepu) )?(\w+ \w+)/g)]
      .flatMap(([, name]) => namedCompanies(name)))];
    if (direct.length === 1) return { company: direct[0] };
    return proposed && current.includes(proposed) ? { company: proposed } : { ambiguous: true };
  }
  if (proposed && userTurns.some((text) => namedCompanies(text).includes(proposed) || hasName(text, proposed))) {
    return { company: proposed };
  }

  for (const turn of [...userTurns].reverse()) {
    const mentioned = namedCompanies(turn);
    if (mentioned.length === 1) return { company: mentioned[0] };
    if (mentioned.length > 1) return { ambiguous: true };
  }
  return proposed ? { unconfirmed: true } : {};
}

function companyAtStart(text: string) {
  const heading = normalize(text).replace(/^(?:firma|sklep|marka) /, "");
  return companies.find(({ alias }) => alias.test(heading))?.name;
}

export function documentKnowledgeCompany(title: string, opening: string, requested?: string) {
  const heading = opening.split(/\r?\n/, 3).join("\n");
  const declared = /^(?:firma|marka)\s*:\s*([^\r\n]+)/imu.exec(heading)?.[1]?.trim();
  const declaration = declared ? companyAtStart(declared) ?? declared : undefined;
  const fromTitle = companyAtStart(title);
  const fromOpening = companyAtStart(opening);
  const possible = [declaration, fromTitle, fromOpening].filter((value): value is string => Boolean(value));
  if (possible.length) {
    return possible.every((value) => normalize(value) === normalize(possible[0])) ? possible[0] : null;
  }

  // W tytule z separatorem przyjmij nazwę firmy jako osobną część nagłówka.
  if (requested && title.split(/\s+[—–|:-]\s+/).some((part) => normalize(part) === normalize(requested))) {
    return requested;
  }
  return null;
}

export function sameKnowledgeCompany(left: string, right: string) {
  return normalize(left) === normalize(right);
}
