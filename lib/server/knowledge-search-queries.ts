export function productPriceSearchQuery(userQuestion: string, company?: string) {
  const question = userQuestion.trim().replace(/\s+(?:podaj|pokaż|wskaż) źródło[.!]?$/iu, "").trim();
  if (!company || question.length > 120 || !/^(?:ile kosztuje|jaka jest cena|podaj cenę)\s/iu.test(question)) return;
  if (/[?!]\s*\S/u.test(question) || /\s(?:i|oraz|czy)\s/iu.test(question)) return;
  if (/\b(?:dostaw|wysyłk|przesyłk|paczkomat|kurier|pakiet|abonament|subskrypc|zestaw|rabat|promocj|zwrot)\p{L}*/iu.test(question)) return;

  const catalog = company === "Półka Klonu" ? "Cennik produktów dla ludzi i zwierząt." : "Cennik produktów.";
  return catalog + " Cena pojedynczego opakowania i liczba sztuk. " + question;
}
