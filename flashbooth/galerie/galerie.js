"use strict";
(() => {
  // Jetons web CloudKit : publics par nature, limités à ce site. Ils ne permettent que de lire une fiche dont on a le nom.
  const JETONS = { production: "", development: "851381d9712d0b7f7cd4cc1dbabf43930a8c0600e6cda04ae15455c462a0a0d5" };
  const BASE = new URLSearchParams(location.search).has("dev") ? "development" : "production";
  const URL_BASE = `https://api.apple-cloudkit.com/database/1/iCloud.com.regemathieu.flashbooth/${BASE}/public/records/lookup`;
  const PAR_PAGE = 30;
  const FRAICHEUR = 20 * 60 * 1000;   // les adresses des fichiers iCloud ne durent pas
  const $ = (id) => document.getElementById(id);

  // MARK: Langue
  const langue = (() => {
    const dispo = Object.keys(TEXTES);
    for (const brute of navigator.languages || [navigator.language || "en"]) {
      const l = brute.toLowerCase(), base = l.split("-")[0];
      if (base === "zh") return /hant|tw|hk|mo/.test(l) ? "zh-Hant" : "zh-Hans";
      if (base === "pt") return l === "pt-br" || l === "pt" ? "pt-BR" : "pt-PT";
      if (base === "nb" || base === "nn") return "no";
      const trouve = dispo.find((d) => d.toLowerCase() === l) || dispo.find((d) => d === base);
      if (trouve) return trouve;
    }
    return "en";
  })();
  const t = (cle) => TEXTES[langue][cle] || TEXTES.en[cle];
  document.documentElement.lang = langue;
  document.documentElement.dir = ["ar", "he"].includes(langue) ? "rtl" : "ltr";
  $("reessayer").textContent = t("reessayer");
  $("confidentialite").textContent = t("confidentialite");
  $("signaler").textContent = t("signaler");
  $("partager").textContent = t("partager");
  $("telecharger").textContent = t("telecharger");
  for (const id of ["precedente", "suivante", "fermer"]) $(id).setAttribute("aria-label", t(id));

  // MARK: Lecture d'iCloud
  const code = decodeURIComponent(location.hash.slice(1));
  $("signaler").href = `mailto:regemathieu.applis@icloud.com?subject=${encodeURIComponent("Flashbooth : " + t("signaler") + " (" + code + ")")}`;

  async function lire(noms) {
    const reponse = await fetch(`${URL_BASE}?ckAPIToken=${encodeURIComponent(JETONS[BASE])}`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ records: noms.map((recordName) => ({ recordName })) }),
    });
    if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
    return (await reponse.json()).records.filter((f) => !f.serverErrorCode);
  }
  const valeur = (fiche, champ) => fiche.fields[champ]?.value;
  const adresse = (fiche, champ, nom) =>
    valeur(fiche, champ)?.downloadURL?.replace("${f}", encodeURIComponent(nom));

  let page = null;        // fiche Evenement ou Selection
  let ordre = [];         // noms des fiches Media, les plus récentes d'abord
  let demandes = 0;       // combien de noms d'« ordre » ont déjà été demandés
  const medias = new Map();
  let enCours = false;

  function ranger(fiche) {
    const nom = valeur(fiche, "nomFichier") || "photo.jpg";
    const media = {
      nom: fiche.recordName, fichier: nom, type: valeur(fiche, "type"), lu: Date.now(),
      url: adresse(fiche, "fichier", nom), vignette: adresse(fiche, "miniature", "miniature.jpg"),
    };
    medias.set(media.nom, media);
    return media;
  }

  /// Media avec une adresse encore valable.
  async function frais(nom) {
    const media = medias.get(nom);
    if (media && Date.now() - media.lu < FRAICHEUR) return media;
    const [fiche] = await lire([nom]);
    return fiche ? ranger(fiche) : null;
  }

  // MARK: Grille
  function vignette(media) {
    const li = document.createElement("li"), bouton = document.createElement("button"), img = document.createElement("img");
    li.dataset.nom = media.nom;
    bouton.type = "button";
    if (media.type === "video") bouton.className = "video";
    img.alt = t(media.type === "video" ? "video" : "photo");
    img.loading = "lazy";
    img.decoding = "async";
    img.src = media.vignette || media.url;
    img.addEventListener("error", async () => {
      medias.delete(media.nom);
      const neuf = await frais(media.nom).catch(() => null);
      if (neuf) img.src = neuf.vignette || neuf.url; else li.remove();
    }, { once: true });
    bouton.append(img);
    bouton.addEventListener("click", () => ouvrir(media.nom));
    li.append(bouton);
    return li;
  }

  async function suite() {
    if (enCours || demandes >= ordre.length) return;
    enCours = true;
    try {
      const lot = ordre.slice(demandes, demandes + PAR_PAGE);
      const fiches = new Map((await lire(lot)).filter((f) => f.recordType === "Media").map((f) => [f.recordName, f]));
      demandes += lot.length;
      for (const nom of lot) if (fiches.has(nom)) $("grille").append(vignette(ranger(fiches.get(nom))));
      dire();
    } finally {
      enCours = false;
    }
    // Encore de la place à l'écran : l'observateur ne se redéclenche pas tout seul.
    if ($("suite").getBoundingClientRect().top < innerHeight + 600) await suite();
  }

  function dire(message, reessayer = false) {
    $("message").textContent = message ?? ($("grille").children.length || demandes < ordre.length ? "" : t("vide"));
    $("reessayer").hidden = !reessayer;
  }

  /// Première lecture, puis mises à jour pendant la soirée.
  async function charger() {
    if (!/^[a-z0-9-]{10,40}$/.test(code)) return dire(t("absente"));
    const [fiche] = await lire([code]);
    const expire = fiche && valeur(fiche, "expireLe");
    if (!fiche || !["Evenement", "Selection"].includes(fiche.recordType) || !expire || expire < Date.now()) {
      page = null;
      $("grille").replaceChildren();
      $("info").textContent = "";
      return dire(t("absente"));
    }
    const premiere = !page;
    page = fiche;
    const nom = valeur(fiche, "nom") || "Flashbooth";
    $("titre").textContent = nom;
    document.title = nom;
    const jour = new Intl.DateTimeFormat(langue, { dateStyle: "long" }).format(new Date(expire));
    $("info").textContent = t("jusquau").replace("{date}", jour);

    const noms = (valeur(fiche, "medias") || []).slice().reverse();
    if (premiere) {
      ordre = noms;
      await suite();
    } else if (!enCours) {
      const garde = new Set(noms), connus = new Set(ordre);
      for (const li of [...$("grille").children]) if (!garde.has(li.dataset.nom)) li.remove();
      const nouveaux = noms.filter((n) => !connus.has(n));
      demandes -= ordre.slice(0, demandes).filter((n) => !garde.has(n)).length;
      ordre = ordre.filter((n) => garde.has(n));
      for (let i = 0; i < nouveaux.length; i += 100) {
        const lot = nouveaux.slice(i, i + 100);
        const fiches = new Map((await lire(lot)).filter((f) => f.recordType === "Media").map((f) => [f.recordName, f]));
        $("grille").prepend(...lot.filter((n) => fiches.has(n)).map((n) => vignette(ranger(fiches.get(n)))));
        ordre = [...lot, ...ordre];
        demandes += lot.length;
      }
    }
    dire();
  }

  async function essayer() {
    try {
      await charger();
    } catch {
      // Une mise à jour ratée ne cache pas les photos déjà là.
      if (!$("grille").children.length) dire(t("erreur"), true);
    }
  }

  // MARK: Visionneuse
  let ouvert = null, contenu = null, adresseLocale = null;
  const voisins = () => [...$("grille").children].map((li) => li.dataset.nom);

  function vider() {
    $("cadre").replaceChildren();
    if (adresseLocale) URL.revokeObjectURL(adresseLocale);
    adresseLocale = contenu = null;
  }

  async function ouvrir(nom) {
    ouvert = nom;
    vider();
    $("partager").hidden = true;
    if (!$("visionneuse").open) $("visionneuse").showModal();
    const liste = voisins(), place = liste.indexOf(nom);
    $("precedente").disabled = place <= 0;
    $("suivante").disabled = place < 0 || place >= liste.length - 1;
    if (place >= liste.length - 3) suite().catch(() => {});
    try {
      const media = await frais(nom);
      if (ouvert !== nom || !media) return;
      $("telecharger").href = media.url;
      $("telecharger").download = media.fichier;
      let vue;
      if (media.type === "video") {
        vue = document.createElement("video");
        Object.assign(vue, { controls: true, loop: true, muted: true, autoplay: true, playsInline: true, poster: media.vignette || "" });
        vue.src = media.url;
      } else {
        vue = document.createElement("img");
        vue.alt = t("photo");
        vue.src = media.vignette || media.url;
      }
      $("cadre").replaceChildren(vue);
      // Le fichier entier, gardé en mémoire : le partage doit partir dès le toucher, sans attendre le réseau.
      const reponse = await fetch(media.url);
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      const blob = await reponse.blob();
      if (ouvert !== nom) return;
      const type = { gif: "image/gif", video: "video/mp4" }[media.type] || "image/jpeg";
      contenu = new File([blob], media.fichier, { type });
      adresseLocale = URL.createObjectURL(contenu);
      if (media.type !== "video") vue.src = adresseLocale;
      // « download » n'agit que sur une adresse du même site : Safari ouvrirait celle d'iCloud.
      $("telecharger").href = adresseLocale;
      $("partager").hidden = !navigator.canShare?.({ files: [contenu] });
    } catch {
      if (ouvert === nom && !$("cadre").children.length) $("cadre").textContent = t("erreur");
    }
  }

  const bouger = (pas) => {
    const liste = voisins(), nom = liste[liste.indexOf(ouvert) + pas];
    if (nom) ouvrir(nom);
  };
  $("precedente").addEventListener("click", () => bouger(-1));
  $("suivante").addEventListener("click", () => bouger(1));
  $("fermer").addEventListener("click", () => $("visionneuse").close());
  $("visionneuse").addEventListener("close", () => {
    const li = [...$("grille").children].find((e) => e.dataset.nom === ouvert);
    ouvert = null;
    vider();
    li?.firstElementChild.focus();
  });
  $("visionneuse").addEventListener("keydown", (e) => {
    const sens = document.documentElement.dir === "rtl" ? -1 : 1;
    if (e.key === "ArrowLeft") bouger(-sens);
    if (e.key === "ArrowRight") bouger(sens);
  });
  $("partager").addEventListener("click", () => {
    if (contenu) navigator.share({ files: [contenu] }).catch(() => {});
  });

  // MARK: Démarrage
  $("reessayer").addEventListener("click", essayer);
  addEventListener("hashchange", () => location.reload());
  new IntersectionObserver((e) => { if (e[0].isIntersecting) suite().catch(() => {}); }, { rootMargin: "600px" }).observe($("suite"));
  setInterval(() => { if (!document.hidden && page?.recordType !== "Selection") essayer(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) essayer(); });
  essayer();
})();
