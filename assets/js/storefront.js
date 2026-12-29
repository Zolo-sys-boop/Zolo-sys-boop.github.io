import { CONFIG, isSupabaseConfigured } from "./config.js";
import { getSupabase } from "./supabase.js";

const demoProducts = [
  { id: "demo-1", name: "Roblox Gift Card — $10", brand: "Roblox", description: "A digital Roblox gift card for adding credit to a Roblox account. Check the card's region before purchase.", denomination: 10, price_usd: 10, region: "United States", badge: "DIGITAL", stock_status: "available", is_featured: true, is_active: true, sort_order: 1 },
  { id: "demo-2", name: "Roblox Gift Card — $25", brand: "Roblox", description: "A higher-value Roblox gift card. Redeem through the official Roblox gift card page, subject to regional terms.", denomination: 25, price_usd: 25, region: "United States", badge: "POPULAR", stock_status: "available", is_featured: true, is_active: true, sort_order: 2 },
  { id: "demo-3", name: "Roblox Gift Card — $50", brand: "Roblox", description: "A larger Roblox gift card denomination. Confirm regional compatibility and seller authorization before ordering.", denomination: 50, price_usd: 50, region: "United States", badge: "GIFT PICK", stock_status: "low", is_featured: false, is_active: true, sort_order: 3 }
];

const rates = { USD: 1, EUR: 0.92, GBP: 0.79, CAD: 1.36, AUD: 1.52, BRL: 5.05 };
const locales = { en: "en-US", es: "es-ES", "pt-BR": "pt-BR", fr: "fr-FR", de: "de-DE" };
const copy = {
  en: { announcement:"Digital gift cards, without the clutter.", learnMore:"How it works", navShop:"Shop cards", navHow:"How it works", navHelp:"Help", admin:"Admin", heroEyebrow:"THE DIGITAL GIFT CARD EDIT", heroTitle:"Good gifts.<br><em>Instant</em> possibilities.", heroText:"A simple collection of digital gift cards for games, entertainment and everyday favorites. Choose a card, check the details, and make someone's day.", browseCards:"Browse gift cards", heroNote:"Curated digital essentials", heroFoot:"A BETTER KIND OF GIFT", trustOne:"Digital gift card catalog", trustTwo:"Clear denominations & regions", trustThree:"Human support when you need it", shopEyebrow:"THE CURRENT SELECTION", shopTitle:"Cards worth<br><em>giving.</em>", shopText:"Browse the collection. Product availability, regions and denominations are shown on each card.", items:"ITEMS", filterAll:"All cards", sortedBy:"SORTED BY", sortFeatured:"FEATURED", loading:"Loading the collection…", catalogFootnote:"Prices shown in your selected currency are estimates using indicative exchange rates. The listing price is stored in USD.", howEyebrow:"A FEW GOOD STEPS", howTitle:"Simple from<br><em>start to gift.</em>", howText:"No maze of menus. Just the information you need to choose the right card.", backToShop:"Back to the collection", stepOneTitle:"Find their favorite", stepOneText:"Choose a brand and denomination that suits the person you're buying for.", stepTwoTitle:"Check the details", stepTwoText:"Review the card's value, region and current availability before you enquire.", stepThreeTitle:"Get in touch", stepThreeText:"Contact the store for availability and fulfilment details. Only buy from sellers you trust.", helpEyebrow:"NEED A HAND?", helpTitle:"A real person.<br><em>A clear answer.</em>", helpText:"Questions about a region, denomination or a listed card? Reach out before you buy.", contactSupport:"Contact support", supportHours:"Support details are configured by the store owner.", footerNote:"A focused catalog of digital gift cards.", ownerAccess:"Store owner access", details:"VIEW DETAILS", ask:"Ask availability", unavailable:"Out of stock", low:"Low stock", available:"Available", region:"REGION", value:"CARD VALUE", price:"LISTING PRICE", empty:"No cards are listed yet. Please check back soon.", configNote:"Preview catalog — connect Supabase to load and manage live products." },
  es: { announcement:"Tarjetas regalo digitales, sin complicaciones.", learnMore:"Cómo funciona", navShop:"Ver tarjetas", navHow:"Cómo funciona", navHelp:"Ayuda", admin:"Admin", heroEyebrow:"SELECCIÓN DE TARJETAS DIGITALES", heroTitle:"Buenos regalos.<br><em>Grandes</em> posibilidades.", heroText:"Una colección sencilla de tarjetas regalo digitales para juegos, entretenimiento y favoritos cotidianos. Elige una tarjeta y consulta los detalles.", browseCards:"Ver tarjetas", heroNote:"Selección digital", heroFoot:"UNA MEJOR FORMA DE REGALAR", trustOne:"Catálogo de tarjetas digitales", trustTwo:"Valores y regiones claros", trustThree:"Atención personal cuando la necesites", shopEyebrow:"SELECCIÓN ACTUAL", shopTitle:"Tarjetas para<br><em>regalar.</em>", shopText:"Explora la colección. La disponibilidad, región y denominación aparecen en cada tarjeta.", items:"ARTÍCULOS", filterAll:"Todas", sortedBy:"ORDENADO POR", sortFeatured:"DESTACADOS", loading:"Cargando colección…", catalogFootnote:"Los precios en otras monedas son estimaciones con tipos de cambio indicativos. El precio se guarda en USD.", howEyebrow:"UNOS SENCILLOS PASOS", howTitle:"Fácil desde<br><em>el inicio.</em>", howText:"Sin menús complicados. Solo la información necesaria para elegir.", backToShop:"Volver a la colección", stepOneTitle:"Encuentra su favorito", stepOneText:"Elige una marca y un valor adecuado para esa persona.", stepTwoTitle:"Revisa los detalles", stepTwoText:"Comprueba el valor, la región y la disponibilidad antes de preguntar.", stepThreeTitle:"Ponte en contacto", stepThreeText:"Pregunta por la disponibilidad y la entrega. Compra solo a vendedores de confianza.", helpEyebrow:"¿NECESITAS AYUDA?", helpTitle:"Una persona real.<br><em>Una respuesta clara.</em>", helpText:"¿Dudas sobre una región, un valor o una tarjeta? Escríbenos antes de comprar.", contactSupport:"Contactar soporte", supportHours:"El propietario configura los datos de soporte.", footerNote:"Un catálogo selecto de tarjetas regalo digitales.", ownerAccess:"Acceso del propietario", details:"VER DETALLES", ask:"Consultar disponibilidad", unavailable:"Agotada", low:"Pocas unidades", available:"Disponible", region:"REGIÓN", value:"VALOR", price:"PRECIO", empty:"Todavía no hay tarjetas publicadas.", configNote:"Catálogo de prueba: conecta Supabase para gestionar productos reales." },
  "pt-BR": { announcement:"Gift cards digitais, sem complicação.", learnMore:"Como funciona", navShop:"Ver cartões", navHow:"Como funciona", navHelp:"Ajuda", admin:"Admin", heroEyebrow:"SELEÇÃO DE GIFT CARDS", heroTitle:"Presentes bons.<br><em>Novas</em> possibilidades.", heroText:"Uma coleção simples de gift cards digitais para jogos, entretenimento e favoritos do dia a dia. Escolha um cartão e confira os detalhes.", browseCards:"Ver gift cards", heroNote:"Essenciais digitais selecionados", heroFoot:"UM JEITO MELHOR DE PRESENTEAR", trustOne:"Catálogo de gift cards digitais", trustTwo:"Valores e regiões claros", trustThree:"Atendimento quando precisar", shopEyebrow:"SELEÇÃO ATUAL", shopTitle:"Cartões para<br><em>presentear.</em>", shopText:"Explore a coleção. Disponibilidade, região e valor aparecem em cada cartão.", items:"ITENS", filterAll:"Todos", sortedBy:"ORDENADO POR", sortFeatured:"DESTAQUES", loading:"Carregando coleção…", catalogFootnote:"Preços em outras moedas são estimativas com câmbios indicativos. O preço cadastrado fica em USD.", howEyebrow:"ALGUNS PASSOS", howTitle:"Simples do<br><em>início ao presente.</em>", howText:"Sem menus complicados. Só as informações necessárias para escolher.", backToShop:"Voltar à coleção", stepOneTitle:"Encontre o favorito", stepOneText:"Escolha uma marca e um valor ideal para a pessoa.", stepTwoTitle:"Confira os detalhes", stepTwoText:"Veja o valor, a região e a disponibilidade antes de consultar.", stepThreeTitle:"Fale com a loja", stepThreeText:"Consulte disponibilidade e entrega. Compre apenas de vendedores confiáveis.", helpEyebrow:"PRECISA DE AJUDA?", helpTitle:"Uma pessoa real.<br><em>Uma resposta clara.</em>", helpText:"Dúvidas sobre região, valor ou cartão? Fale conosco antes de comprar.", contactSupport:"Falar com suporte", supportHours:"O proprietário configura os dados de suporte.", footerNote:"Um catálogo selecionado de gift cards digitais.", ownerAccess:"Acesso do proprietário", details:"VER DETALHES", ask:"Consultar disponibilidade", unavailable:"Esgotado", low:"Poucas unidades", available:"Disponível", region:"REGIÃO", value:"VALOR", price:"PREÇO", empty:"Ainda não há cartões publicados.", configNote:"Catálogo de demonstração: conecte o Supabase para gerenciar produtos." },
  fr: { announcement:"Cartes cadeaux numériques, en toute simplicité.", learnMore:"Comment ça marche", navShop:"Voir les cartes", navHow:"Comment ça marche", navHelp:"Aide", admin:"Admin", heroEyebrow:"SÉLECTION DE CARTES CADEAUX", heroTitle:"De beaux cadeaux.<br><em>De belles</em> possibilités.", heroText:"Une collection simple de cartes cadeaux numériques pour les jeux, les loisirs et les petits plaisirs du quotidien. Choisissez une carte et consultez les détails.", browseCards:"Voir les cartes", heroNote:"Essentiels numériques sélectionnés", heroFoot:"UNE MEILLEURE FAÇON D'OFFRIR", trustOne:"Catalogue de cartes numériques", trustTwo:"Valeurs et régions précises", trustThree:"Une aide humaine si besoin", shopEyebrow:"SÉLECTION DU MOMENT", shopTitle:"Des cartes à<br><em>offrir.</em>", shopText:"Parcourez la collection. Disponibilité, région et valeur sont indiquées sur chaque carte.", items:"ARTICLES", filterAll:"Toutes", sortedBy:"TRIÉ PAR", sortFeatured:"À LA UNE", loading:"Chargement de la collection…", catalogFootnote:"Les prix dans d'autres devises sont estimatifs. Le prix enregistré est en USD.", howEyebrow:"QUELQUES ÉTAPES", howTitle:"Simple du<br><em>début au cadeau.</em>", howText:"Pas de menus compliqués. Juste les informations utiles pour choisir.", backToShop:"Retour à la collection", stepOneTitle:"Trouvez son préféré", stepOneText:"Choisissez une marque et une valeur adaptées à la personne.", stepTwoTitle:"Vérifiez les détails", stepTwoText:"Consultez la valeur, la région et la disponibilité avant de demander.", stepThreeTitle:"Contactez la boutique", stepThreeText:"Demandez les disponibilités et les modalités. Achetez auprès de vendeurs de confiance.", helpEyebrow:"BESOIN D'AIDE ?", helpTitle:"Une vraie personne.<br><em>Une réponse claire.</em>", helpText:"Une question sur une région, une valeur ou une carte ? Contactez-nous avant l'achat.", contactSupport:"Contacter le support", supportHours:"Les coordonnées sont configurées par le propriétaire.", footerNote:"Un catalogue ciblé de cartes cadeaux numériques.", ownerAccess:"Accès propriétaire", details:"DÉTAILS", ask:"Demander la disponibilité", unavailable:"Épuisé", low:"Stock limité", available:"Disponible", region:"RÉGION", value:"VALEUR", price:"PRIX", empty:"Aucune carte n'est encore publiée.", configNote:"Catalogue de démonstration : connectez Supabase pour gérer les produits." },
  de: { announcement:"Digitale Geschenkkarten, ganz unkompliziert.", learnMore:"So funktioniert's", navShop:"Karten ansehen", navHow:"So funktioniert's", navHelp:"Hilfe", admin:"Admin", heroEyebrow:"DIE AUSWAHL DIGITALER GESCHENKKARTEN", heroTitle:"Gute Geschenke.<br><em>Neue</em> Möglichkeiten.", heroText:"Eine klare Auswahl digitaler Geschenkkarten für Spiele, Unterhaltung und Lieblingsmarken. Karte auswählen und Details prüfen.", browseCards:"Karten ansehen", heroNote:"Ausgewählte digitale Essentials", heroFoot:"GESCHENKE, BESSER GEMACHT", trustOne:"Katalog digitaler Geschenkkarten", trustTwo:"Klare Werte und Regionen", trustThree:"Persönliche Hilfe bei Bedarf", shopEyebrow:"DIE AKTUELLE AUSWAHL", shopTitle:"Karten zum<br><em>Verschenken.</em>", shopText:"Entdecke die Auswahl. Verfügbarkeit, Region und Wert stehen auf jeder Karte.", items:"ARTIKEL", filterAll:"Alle Karten", sortedBy:"SORTIERT NACH", sortFeatured:"EMPFOHLEN", loading:"Auswahl wird geladen…", catalogFootnote:"Preise in anderen Währungen sind Schätzungen. Der hinterlegte Preis lautet auf USD.", howEyebrow:"IN WENIGEN SCHRITTEN", howTitle:"Einfach vom<br><em>Start bis zum Geschenk.</em>", howText:"Keine komplizierten Menüs. Nur die Informationen, die du brauchst.", backToShop:"Zurück zur Auswahl", stepOneTitle:"Lieblingskarte finden", stepOneText:"Wähle eine Marke und einen Wert, der zur beschenkten Person passt.", stepTwoTitle:"Details prüfen", stepTwoText:"Prüfe Wert, Region und Verfügbarkeit, bevor du anfragst.", stepThreeTitle:"Kontakt aufnehmen", stepThreeText:"Frage Verfügbarkeit und Lieferung an. Kaufe nur bei vertrauenswürdigen Verkäufern.", helpEyebrow:"BRAUCHST DU HILFE?", helpTitle:"Ein echter Mensch.<br><em>Eine klare Antwort.</em>", helpText:"Fragen zu Region, Wert oder Karte? Melde dich vor dem Kauf.", contactSupport:"Support kontaktieren", supportHours:"Die Supportdaten werden vom Shopbetreiber festgelegt.", footerNote:"Ein ausgewählter Katalog digitaler Geschenkkarten.", ownerAccess:"Shopbetreiber-Zugang", details:"DETAILS", ask:"Verfügbarkeit anfragen", unavailable:"Nicht verfügbar", low:"Wenig Bestand", available:"Verfügbar", region:"REGION", value:"KARTENWERT", price:"PREIS", empty:"Es sind noch keine Karten gelistet.", configNote:"Demo-Katalog: Verbinde Supabase, um Produkte live zu verwalten." }
};

const state = { products: [], filter: "all", language: localStorage.getItem("km-language") || "en", currency: localStorage.getItem("km-currency") || "USD" };
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));

function t(key) { return copy[state.language]?.[key] || copy.en[key] || key; }
function setLanguage(language) {
  state.language = copy[language] ? language : "en";
  localStorage.setItem("km-language", state.language);
  document.documentElement.lang = state.language;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const value = t(node.dataset.i18n);
    node.innerHTML = value;
  });
  renderFilters();
  renderProducts();
}
function setCurrency(currency) {
  state.currency = rates[currency] ? currency : "USD";
  localStorage.setItem("km-currency", state.currency);
  renderProducts();
}
function formatMoney(usd) {
  const amount = Number(usd || 0) * rates[state.currency];
  return new Intl.NumberFormat(locales[state.language], { style: "currency", currency: state.currency, maximumFractionDigits: 2 }).format(amount);
}
function productBrands() { return [...new Set(state.products.map((product) => product.brand).filter(Boolean))].sort((a,b) => a.localeCompare(b)); }
function renderFilters() {
  const host = $("#catalog-filters");
  if (!host) return;
  const brands = productBrands();
  const all = `<button class="filter-button ${state.filter === "all" ? "active" : ""}" data-filter="all">${escapeHtml(t("filterAll"))}</button>`;
  host.innerHTML = all + brands.map((brand) => `<button class="filter-button ${state.filter === brand ? "active" : ""}" data-filter="${escapeHtml(brand)}">${escapeHtml(brand)}</button>`).join("");
  host.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => { state.filter = button.dataset.filter; renderFilters(); renderProducts(); }));
}
function safeImageUrl(url) {
  try { const parsed = new URL(url); return parsed.protocol === "https:" ? parsed.href : ""; } catch { return ""; }
}
function availabilityLabel(status) { return status === "out" ? t("unavailable") : status === "low" ? t("low") : t("available"); }
function productCard(product, index) {
  const img = safeImageUrl(product.image_url || "");
  const isOut = product.stock_status === "out";
  const contactName = CONFIG.SUPPORT_TELEGRAM.replace(/^@/, "");
  const message = encodeURIComponent(`Hello, I'm asking about: ${product.name} (${product.region}).`);
  const contactHref = /^[a-zA-Z0-9_]{5,32}$/.test(contactName) && contactName !== "your_support_username" ? `https://t.me/${contactName}?text=${message}` : "#help";
  const visual = img ? `<img class="product-image" src="${escapeHtml(img)}" alt="${escapeHtml(product.name)}" loading="lazy">` : `<div class="product-art product-art-${index % 4}"><span class="product-art-brand">${escapeHtml((product.brand || "G").slice(0,1).toUpperCase())}</span><span class="product-art-name">${escapeHtml(product.brand || "GIFT CARD")}</span><span class="product-art-value">${escapeHtml(formatMoney(product.denomination))}</span><span class="product-art-code">DIGITAL / ${String(index + 1).padStart(2,"0")}</span></div>`;
  return `<article class="product-card">
    <div class="product-visual">${visual}<span class="product-badge">${escapeHtml(product.badge || "DIGITAL")}</span><span class="availability availability-${escapeHtml(product.stock_status || "available")}">${escapeHtml(availabilityLabel(product.stock_status))}</span></div>
    <div class="product-info"><div class="product-title-line"><span class="product-brand">${escapeHtml(product.brand)}</span><span class="product-region">${escapeHtml(product.region || "Global")}</span></div><h3>${escapeHtml(product.name)}</h3><p class="product-description">${escapeHtml(product.description || "Digital gift card. Check regional terms before purchase.")}</p>
      <div class="product-meta"><div><span>${escapeHtml(t("value"))}</span><strong>${formatMoney(product.denomination)}</strong></div><div><span>${escapeHtml(t("price"))}</span><strong>${formatMoney(product.price_usd)}</strong></div></div>
      <a class="product-action ${isOut ? "is-disabled" : ""}" href="${isOut ? "#" : contactHref}" ${isOut ? "aria-disabled=\"true\"" : "target=\"_blank\" rel=\"noopener\""}><span>${escapeHtml(isOut ? t("unavailable") : t("ask"))}</span><span>↗</span></a>
    </div>
  </article>`;
}
function renderProducts() {
  const host = $("#product-grid");
  if (!host) return;
  const products = state.products.filter((item) => state.filter === "all" || item.brand === state.filter).sort((a,b) => Number(b.is_featured) - Number(a.is_featured) || Number(a.sort_order || 0) - Number(b.sort_order || 0));
  $("#selection-count").innerHTML = `${products.length.toString().padStart(2,"0")} <span>${escapeHtml(t("items"))}</span>`;
  host.innerHTML = products.length ? products.map(productCard).join("") : `<div class="empty-catalog"><span>✳</span><h3>${escapeHtml(t("empty"))}</h3></div>`;
  host.querySelectorAll(".is-disabled").forEach((link) => link.addEventListener("click", (event) => event.preventDefault()));
}
let catalogLoadVersion = 0;
async function loadProducts() {
  const loadVersion = ++catalogLoadVersion;
  const supabase = getSupabase();
  if (!supabase) {
    state.products = [];
    $("#product-grid").innerHTML = `<div class="empty-catalog"><span>!</span><h3>Store setup is incomplete.</h3><p>Connect Supabase to load the catalog.</p></div>`;
    renderFilters(); renderProducts();
    return;
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (loadVersion !== catalogLoadVersion) return;
  if (sessionError) {
    $("#product-grid").innerHTML = `<div class="empty-catalog"><span>!</span><h3>Sign-in check failed.</h3><p>${escapeHtml(sessionError.message)}</p></div>`;
    return;
  }
  if (!sessionData.session?.user) {
    state.products = [];
    renderFilters(); renderProducts();
    return;
  }

  const { data, error } = await supabase.from("products").select("*").eq("is_active", true).order("is_featured", { ascending: false }).order("sort_order", { ascending: true });
  if (loadVersion !== catalogLoadVersion) return;
  if (error) {
    $("#product-grid").innerHTML = `<div class="empty-catalog"><span>!</span><h3>Catalog could not be loaded.</h3><p>${escapeHtml(error.message)}</p></div>`;
    return;
  }
  state.products = data || [];
  renderFilters(); renderProducts();
}

const languageSelect = $("#language-select");
const currencySelect = $("#currency-select");
if (languageSelect) { languageSelect.value = state.language; languageSelect.addEventListener("change", () => setLanguage(languageSelect.value)); }
if (currencySelect) { currencySelect.value = state.currency; currencySelect.addEventListener("change", () => setCurrency(currencySelect.value)); }
const support = $("#support-link");
if (support) {
  const username = CONFIG.SUPPORT_TELEGRAM.replace(/^@/, "");
  if (/^[a-zA-Z0-9_]{5,32}$/.test(username) && username !== "your_support_username") support.href = `https://t.me/${username}`;
  else support.addEventListener("click", (event) => { event.preventDefault(); const toast = $("#toast"); toast.textContent = "Store support has not been configured yet."; toast.classList.add("show"); setTimeout(() => toast.classList.remove("show"), 3000); });
}
$("#year").textContent = new Date().getFullYear();
const menuToggle = $("#menu-toggle");
if (menuToggle) menuToggle.addEventListener("click", () => { const expanded = menuToggle.getAttribute("aria-expanded") === "true"; menuToggle.setAttribute("aria-expanded", String(!expanded)); document.querySelector(".main-nav")?.classList.toggle("open", !expanded); });
setLanguage(state.language);
setCurrency(state.currency);

const authClient = getSupabase();
if (authClient) {
  authClient.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session?.user) {
      window.setTimeout(() => loadProducts(), 0);
    } else if (event === "SIGNED_OUT") {
      state.products = [];
      renderFilters();
      renderProducts();
    }
  });
}
loadProducts();
