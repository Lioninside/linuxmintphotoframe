(function () {
  "use strict";

  const DEFAULT_CONFIG = {
    photo_seconds: 45,
    content_reload_seconds: 60,
    interstitial_every_minutes: 5,
    interstitial_duration_seconds: 40,
    priority_rotation_seconds: 45,
    livecam_enabled: true,
    livecam_url: "https://www.greifenseewetter.ch/Kamera/greifensee2.jpg",
    livecam_every_minutes: 45,
    livecam_duration_seconds: 35,
    livecam_min_refresh_minutes: 15,
    quiz_enabled: true,
    quiz_every_minutes: 10,
    quiz_block_size: 3,
    quiz_question_seconds: 12,
    quiz_answer_seconds: 8,
    quiz_choice_seconds: 22,
    background: "#050506"
  };

  const els = {
    photoLayer: document.getElementById("photoLayer"),
    photoMain: document.getElementById("photoMain"),
    photoBlur: document.getElementById("photoBlur"),
    messageLayer: document.getElementById("messageLayer"),
    messageImage: document.getElementById("messageImage"),
    messageText: document.getElementById("messageText"),
    messageOptions: document.getElementById("messageOptions"),
    emptyLayer: document.getElementById("emptyLayer")
  };

  const state = {
    config: { ...DEFAULT_CONFIG },
    appVersion: "",
    photos: [],
    news: [],
    infoImages: [],
    quiz: [],
    photoIndex: -1,
    lastPhotoUrl: "",
    lastMessageId: "",
    lastVariantKey: "",
    nextNormalMessageAt: 0,
    nextQuizAt: 0,
    nextLivecamAt: 0,
    livecamUrl: "",
    livecamUrlRefreshedAt: 0,
    quizSession: null,
    quizSeenIds: [],
    messageShownAt: {},
    messageVisibleUntil: 0,
    mode: "photo"
  };

  function seconds(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n * 1000 : fallback * 1000;
  }

  function minutes(value, fallback) {
    return seconds(Number(value) * 60, fallback * 60);
  }

  function cacheBusted(path) {
    const sep = path.includes("?") ? "&" : "?";
    return `${path}${sep}t=${Date.now()}`;
  }

  async function fetchJSON(path, fallback) {
    try {
      const res = await fetch(cacheBusted(path), { cache: "no-store" });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.warn("Content load failed:", path, err);
      return fallback;
    }
  }

  function parseLocalDate(value, endOfDay) {
    if (!value) return null;
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnly) {
      const y = Number(dateOnly[1]);
      const m = Number(dateOnly[2]) - 1;
      const d = Number(dateOnly[3]);
      return endOfDay
        ? new Date(y, m, d, 23, 59, 59, 999)
        : new Date(y, m, d, 0, 0, 0, 0);
    }

    const dt = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
    if (dt) {
      return new Date(
        Number(dt[1]),
        Number(dt[2]) - 1,
        Number(dt[3]),
        Number(dt[4]),
        Number(dt[5]),
        Number(dt[6] || 0),
        endOfDay ? 999 : 0
      );
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function dateString(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function timeToMinutes(value) {
    if (!value || typeof value !== "string") return null;
    const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }

  function isInTimeWindow(item, now) {
    const rules = item.rules && typeof item.rules === "object" ? item.rules : {};
    const after = timeToMinutes(item.after_time || rules.after_time);
    const before = timeToMinutes(item.before_time || rules.before_time);
    if (after === null && before === null) return true;

    const current = now.getHours() * 60 + now.getMinutes();
    if (after !== null && before !== null && before < after) {
      return current >= after || current <= before;
    }
    if (after !== null && current < after) return false;
    if (before !== null && current > before) return false;
    return true;
  }

  function isRecurringActive(item, now) {
    const type = String(item.type || "").toLowerCase();
    if (!["weekly", "daily", "annual"].includes(type)) return true;
    if (!isInTimeWindow(item, now)) return false;

    if (type === "daily") return true;

    if (type === "weekly") {
      const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
      return String(item.day_of_week || "").toLowerCase() === weekdays[now.getDay()];
    }

    const month = Number(item.month);
    const day = Number(item.day);
    return month === now.getMonth() + 1 && day === now.getDate();
  }

  function isActive(item, now) {
    const from = parseLocalDate(item.valid_from, false);
    const until = parseLocalDate(item.valid_until, true);
    if (from && now < from) return false;
    if (until && now > until) return false;
    return isInTimeWindow(item, now) && isRecurringActive(item, now);
  }

  function normalizeInfoImage(image) {
    if (!image) return "";
    if (/^(https?:)?\/\//i.test(image) || image.startsWith("/")) return image;
    const clean = image.replace(/^info\//, "").replace(/^\/+/, "");
    return `/data/info/${encodeURIComponent(clean).replace(/%2F/g, "/")}`;
  }

  function stringList(...values) {
    return values
      .flatMap((value) => Array.isArray(value) ? value : [value])
      .map((value) => typeof value === "string" ? value.trim() : "")
      .filter(Boolean);
  }

  function firstString(...values) {
    return stringList(...values)[0] || "";
  }

  function eventTiming(item, now) {
    const event = parseLocalDate(item.event_date, false);
    if (!event) return "none";
    const today = dateString(now);
    const eventDay = dateString(event);
    if (today === eventDay) return "today";
    return today < eventDay ? "before" : "after";
  }

  function variantsForItem(item, now) {
    const timing = eventTiming(item, now);
    if (timing === "today") {
      return stringList(item.variants_today, item.today_variants, item.variants, item.text, item.bubble);
    }
    if (timing === "before") {
      return stringList(item.variants_before, item.before_variants, item.variants, item.text, item.bubble);
    }
    if (timing === "after") {
      return stringList(item.variants_after, item.after_variants, item.variants, item.text, item.bubble);
    }
    return stringList(item.variants, item.text, item.bubble);
  }

  function messageImportance(item) {
    const raw = String(item.importance || item.kind || item.category || item.type || "").toLowerCase();
    if (["background", "filler", "nice_to_have", "nice-to-have"].includes(raw)) return "filler";
    if (["event", "news", "important", "reminder"].includes(raw)) return "news";
    return item.event_date ? "news" : "filler";
  }

  function messageBucket(item, now) {
    if (item.priority) return "priority";
    if (messageImportance(item) === "filler") return "filler";
    if (["weekly", "daily", "annual"].includes(String(item.type || "").toLowerCase())) return "today_news";
    const timing = eventTiming(item, now);
    if (timing === "today") return "today_news";
    if (timing === "before") return "upcoming_news";
    return "news";
  }

  function normalizeTextItem(item, now) {
    const variants = variantsForItem(item, now);
    if (!variants.length) return null;
    const id = item.id || variants[0].slice(0, 48);
    return {
      id: `news:${id}`,
      type: "text",
      variants,
      bucket: messageBucket(item, now),
      priority: !!item.priority,
      every_minutes: item.every_minutes,
      duration_sec: item.duration_sec,
      valid_from: item.valid_from,
      valid_until: item.valid_until,
      event_date: item.event_date,
      importance: messageImportance(item)
    };
  }

  // Bilder, die der Browser nicht laden konnte -- falscher Dateiname, PNG noch
  // nicht auf OneDrive, Sync unterwegs. Ohne diese Liste zeigte der Rahmen bei
  // einem priority-Eintrag ohne Caption einen schwarzen Bildschirm, und zwar
  // so lange, wie der Eintrag gilt. Bei "gute Nacht" waeren das drei Stunden
  // ohne jeden Hinweis, was los ist.
  //
  // Die Liste wird bei jedem loadContent() geleert. Der haeufigste Grund fuer
  // ein fehlendes Bild ist ein Sync, der noch laeuft -- das PNG ist zwei
  // Minuten spaeter da. Ohne das Leeren bliebe es bis zum naechsten
  // Browser-Neustart uebersprungen, also unter Umstaenden wochenlang.
  const brokenImages = new Set();

  function normalizeImageItem(item, now) {
    let image = normalizeInfoImage(item.image);
    const variants = stringList(item.caption_variants, item.variants, item.caption, item.text);
    // Bild kaputt, aber Text da: den Text zeigen. "Heute kommt die Reinigung"
    // stimmt als Satz weiterhin, wenn bloss das PNG fehlt -- den ganzen
    // Eintrag fallenzulassen wuerde die Nachricht wegwerfen, nicht nur das
    // Bild. Erst wenn beides fehlt, gibt es nichts mehr zu zeigen.
    if (image && brokenImages.has(image)) image = "";
    if (!image && !variants.length) return null;
    const id = item.id || item.image || variants[0];
    return {
      id: `image:${id}`,
      type: "image",
      image,
      variants,
      bucket: messageBucket(item, now),
      priority: !!item.priority,
      every_minutes: item.every_minutes,
      duration_sec: item.duration_sec,
      valid_from: item.valid_from,
      valid_until: item.valid_until,
      event_date: item.event_date,
      importance: messageImportance(item)
    };
  }

  function normalizeQuizItem(item, index) {
    if (!item || typeof item !== "object") return null;
    const question = firstString(item.question, item.frage, item.Frage, item.text);
    const answer = firstString(item.answer, item.antwort, item.Antwort, item.solution, item.loesung);
    if (!question || !answer) return null;
    return {
      id: `quiz:${item.id || index + 1}`,
      question,
      answer,
      options: normalizeQuizOptions(item.options, answer)
    };
  }

  // Auswahlfrage: genau drei verschiedene Texte, darunter die richtige Antwort.
  // Alles andere gilt als Freitextfrage -- eine fehlerhafte Liste darf eine
  // Frage nie unbrauchbar machen.
  function normalizeQuizOptions(raw, answer) {
    if (!Array.isArray(raw) || raw.length !== 3) return null;
    const options = raw.map((value) => (typeof value === "string" ? value.trim() : ""));
    if (options.some((value) => !value)) return null;
    const keys = options.map((value) => value.toLocaleLowerCase("de-CH"));
    if (new Set(keys).size !== 3) return null;
    if (!keys.includes(answer.trim().toLocaleLowerCase("de-CH"))) return null;
    return options;
  }

  function activeMessages(priorityOnly) {
    const now = new Date();
    const textItems = (state.news || [])
      .filter((item) => isActive(item, now))
      .map((item) => normalizeTextItem(item, now))
      .filter(Boolean);

    const imageItems = (state.infoImages || [])
      .filter((item) => isActive(item, now))
      .map((item) => normalizeImageItem(item, now))
      .filter(Boolean);

    return [...textItems, ...imageItems]
      .filter((item) => priorityOnly ? item.priority : !item.priority);
  }

  function pickItem(items) {
    if (!items.length) return null;
    const candidates = items.filter((item) => item.id !== state.lastMessageId);
    const pool = candidates.length ? candidates : items;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function weightedPick(groups) {
    const available = groups.filter(([, items, weight]) => items.length && weight > 0);
    if (!available.length) return null;
    const total = available.reduce((sum, [, , weight]) => sum + weight, 0);
    let r = Math.random() * total;
    for (const [, items, weight] of available) {
      r -= weight;
      if (r < 0) return pickItem(items);
    }
    return pickItem(available[available.length - 1][1]);
  }

  function chooseNormalMessage(items) {
    const groups = {
      today: items.filter((item) => item.bucket === "today_news"),
      upcoming: items.filter((item) => item.bucket === "upcoming_news" || item.bucket === "news"),
      filler: items.filter((item) => item.bucket === "filler")
    };

    if (groups.today.length) {
      return weightedPick([
        ["today", groups.today, 0.70],
        ["upcoming", groups.upcoming, 0.15],
        ["filler", groups.filler, 0.15]
      ]);
    }

    if (groups.upcoming.length) {
      return weightedPick([
        ["upcoming", groups.upcoming, 0.45],
        ["filler", groups.filler, 0.55]
      ]);
    }

    return pickItem(groups.filler);
  }

  function pickVariant(item) {
    const variants = item.variants || [];
    if (!variants.length) return "";
    const indexed = variants.map((text, index) => ({ text, key: `${item.id}:${index}` }));
    const candidates = indexed.filter((entry) => entry.key !== state.lastVariantKey);
    const pool = candidates.length ? candidates : indexed;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    state.lastVariantKey = picked.key;
    return picked.text;
  }

  function overlayModes() {
    return ["priority", "interstitial", "livecam", "quiz_question", "quiz_answer"];
  }

  function setOverlayMode(mode) {
    for (const name of overlayModes()) {
      els.messageLayer.classList.toggle(name, name === mode);
    }
  }

  function clearQuizChoice() {
    els.messageLayer.classList.remove("quiz-choice");
    els.messageOptions.classList.add("hidden");
    els.messageOptions.classList.remove("reveal");
    els.messageOptions.style.fontSize = "";
    els.messageOptions.textContent = "";
  }

  function hideMessage() {
    els.messageLayer.classList.add("hidden");
    els.messageLayer.classList.remove("has-image", "image-only");
    clearQuizChoice();
    setOverlayMode("");
    els.messageImage.classList.add("hidden");
    els.messageImage.removeAttribute("src");
    els.messageText.textContent = "";
    state.messageVisibleUntil = 0;
    state.mode = "photo";
  }

  // Auswahlfrage: die groesste Schrift suchen, bei der Frage und Antworten
  // zusammen auf den Schirm passen. Umbrochen wird nur zwischen Woertern; ein
  // zu langes Wort macht die Karte breiter und zaehlt damit als "passt nicht".
  // Die Frage ist immer groesser als die Auswahl (Verhaeltnis 1 : 0.8).
  function fitQuizChoice(card) {
    const maxHeight = window.innerHeight * 0.96;
    const apply = (size) => {
      els.messageText.style.fontSize = `${size}px`;
      els.messageOptions.style.fontSize = `${size * 0.8}px`;
    };
    let low = Math.floor(window.innerHeight * 0.03);
    let high = Math.floor(window.innerHeight * 0.18);
    while (low < high) {
      const size = Math.ceil((low + high) / 2);
      apply(size);
      const fits = card.scrollHeight <= maxHeight
        && card.scrollWidth <= card.clientWidth
        && els.messageText.scrollWidth <= els.messageText.clientWidth;
      if (fits) low = size;
      else high = size - 1;
    }
    apply(low);
  }

  function fitMessageText() {
    els.messageText.style.fontSize = "";
    els.messageOptions.style.fontSize = "";
    const card = els.messageText.closest(".message-card");
    if (!card) return;
    if (els.messageLayer.classList.contains("quiz-choice")) {
      fitQuizChoice(card);
      return;
    }

    const isLargeTextMode = ["quiz_question", "quiz_answer"].includes(state.mode)
      || (!els.messageLayer.classList.contains("has-image") && ["priority", "interstitial"].includes(state.mode));
    const minFont = isLargeTextMode ? Math.max(58, window.innerHeight * 0.06) : Math.max(48, window.innerHeight * 0.05);
    let fontSize = Number.parseFloat(window.getComputedStyle(els.messageText).fontSize) || 96;
    const maxHeight = els.messageLayer.clientHeight * 0.9;
    const maxWidth = els.messageLayer.clientWidth * 0.96;

    for (let i = 0; i < 24; i += 1) {
      const tooTall = card.scrollHeight > maxHeight || els.messageText.scrollHeight > maxHeight;
      const tooWide = card.scrollWidth > maxWidth || els.messageText.scrollWidth > maxWidth;
      if ((!tooTall && !tooWide) || fontSize <= minFont) break;
      fontSize -= 4;
      els.messageText.style.fontSize = `${fontSize}px`;
      els.messageOptions.style.fontSize = `${fontSize}px`;
    }
  }
  function showMessage(item, fallbackDurationMs) {
    if (!item) return;
    state.lastMessageId = item.id;
    state.mode = item.mode || (item.priority ? "priority" : "interstitial");
    clearQuizChoice();
    setOverlayMode(state.mode);

    const hasImage = !!item.image;
    // Ein Infobild, das seinen Text selbst traegt, wird formatfuellend
    // gezeigt (siehe .image-only in styles.css). Mit Caption bleibt es die
    // Karte mit Text darunter -- sonst faende der Text keinen Platz mehr.
    const text = item.text || pickVariant(item);
    els.messageLayer.classList.toggle("has-image", hasImage);
    els.messageLayer.classList.toggle("image-only", hasImage && !text);

    if (hasImage) {
      els.messageImage.src = item.image;
      els.messageImage.classList.remove("hidden");
    } else {
      els.messageImage.classList.add("hidden");
      els.messageImage.removeAttribute("src");
    }

    els.messageText.style.fontSize = "";
    els.messageText.textContent = text;
    els.messageLayer.classList.remove("hidden");
    window.requestAnimationFrame(fitMessageText);
    state.messageVisibleUntil = Date.now() + seconds(item.duration_sec, fallbackDurationMs / 1000);
  }

  function shuffledNextPhoto() {
    if (!state.photos.length) return null;
    if (state.photos.length === 1) return state.photos[0];

    let next = null;
    for (let i = 0; i < 8; i += 1) {
      next = state.photos[Math.floor(Math.random() * state.photos.length)];
      if (next.url !== state.lastPhotoUrl) break;
    }
    return next;
  }

  function showNextPhoto() {
    if (!state.photos.length) {
      els.emptyLayer.classList.remove("hidden");
      els.photoLayer.classList.remove("ready");
      return;
    }

    els.emptyLayer.classList.add("hidden");
    const photo = shuffledNextPhoto();
    if (!photo) return;

    state.lastPhotoUrl = photo.url;
    const url = cacheBusted(photo.url);
    const img = new Image();
    img.onload = () => {
      els.photoLayer.classList.remove("ready");
      window.setTimeout(() => {
        els.photoMain.src = url;
        els.photoBlur.src = url;
        els.photoLayer.classList.add("ready");
      }, 120);
    };
    img.src = url;
  }

  function shuffled(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function pickQuizBlock() {
    if (!state.quiz.length) return [];
    const wanted = Math.max(1, Math.min(Number(state.config.quiz_block_size) || DEFAULT_CONFIG.quiz_block_size, state.quiz.length));
    const unseen = state.quiz.filter((item) => !state.quizSeenIds.includes(item.id));
    const pool = unseen.length >= wanted ? unseen : state.quiz;
    const block = shuffled(pool).slice(0, wanted);
    state.quizSeenIds = [...state.quizSeenIds, ...block.map((item) => item.id)].slice(-Math.max(50, state.quiz.length));
    return block;
  }

  function showQuizQuestion() {
    const session = state.quizSession;
    if (!session) return;
    const item = session.items[session.index];
    if (!item) return;
    session.phase = "question";
    if (item.options) {
      showQuizChoice(item);
      return;
    }
    showMessage({
      id: `${item.id}:question`,
      mode: "quiz_question",
      type: "text",
      variants: [`Quizfrage ${session.index + 1} von ${session.items.length}\n\n${item.question}`],
      duration_sec: state.config.quiz_question_seconds
    }, seconds(state.config.quiz_question_seconds, DEFAULT_CONFIG.quiz_question_seconds));
  }

  // Auswahlfrage: Frage und A/B/C stehen gemeinsam auf dem Schirm. Die
  // Reihenfolge wird bei jedem Zeigen neu gemischt, sonst waere die richtige
  // Antwort mit der Zeit immer dieselbe Zeile.
  function showQuizChoice(item) {
    const seconds_ = state.config.quiz_choice_seconds;
    showMessage({
      id: `${item.id}:question`,
      mode: "quiz_question",
      type: "text",
      variants: [item.question],
      duration_sec: seconds_
    }, seconds(seconds_, DEFAULT_CONFIG.quiz_choice_seconds));

    els.messageOptions.textContent = "";
    shuffled(item.options).forEach((option, i) => {
      const row = document.createElement("div");
      row.className = "message-option";
      if (option.trim().toLocaleLowerCase("de-CH") === item.answer.trim().toLocaleLowerCase("de-CH")) {
        row.classList.add("correct");
      }
      const letter = document.createElement("span");
      letter.className = "message-option-letter";
      letter.textContent = "ABC"[i];
      const label = document.createElement("span");
      label.className = "message-option-text";
      label.textContent = option;
      row.append(letter, label);
      els.messageOptions.append(row);
    });
    els.messageLayer.classList.add("quiz-choice");
    els.messageOptions.classList.remove("hidden", "reveal");
    window.requestAnimationFrame(fitMessageText);
  }

  // Aufloesung an Ort und Stelle: die falschen Zeilen blenden aus, die richtige
  // bleibt stehen. Kein neuer showMessage-Aufruf, sonst wuerde die Karte
  // neu gesetzt und die richtige Antwort spraenge an eine andere Stelle.
  function revealQuizChoice() {
    els.messageOptions.classList.add("reveal");
    state.mode = "quiz_answer";
    state.messageVisibleUntil = Date.now() + seconds(state.config.quiz_answer_seconds, DEFAULT_CONFIG.quiz_answer_seconds);
  }

  function showQuizAnswer() {
    const session = state.quizSession;
    if (!session) return;
    const item = session.items[session.index];
    if (!item) return;
    session.phase = "answer";
    if (item.options) {
      revealQuizChoice();
      return;
    }
    showMessage({
      id: `${item.id}:answer`,
      mode: "quiz_answer",
      type: "text",
      variants: [`Antwort:\n\n${item.answer}`],
      duration_sec: state.config.quiz_answer_seconds
    }, seconds(state.config.quiz_answer_seconds, DEFAULT_CONFIG.quiz_answer_seconds));
  }

  function finishQuiz(now) {
    state.quizSession = null;
    state.nextQuizAt = now + minutes(state.config.quiz_every_minutes, DEFAULT_CONFIG.quiz_every_minutes);
    hideMessage();
  }

  function startQuizBlock(now) {
    const items = pickQuizBlock();
    if (!items.length) {
      state.nextQuizAt = now + minutes(state.config.quiz_every_minutes, DEFAULT_CONFIG.quiz_every_minutes);
      return false;
    }
    state.quizSession = { items, index: 0, phase: "question" };
    showQuizQuestion();
    return true;
  }

  function tickQuiz(now) {
    if (!state.quizSession) return false;
    if (["quiz_question", "quiz_answer"].includes(state.mode) && now < state.messageVisibleUntil) return true;

    if (state.quizSession.phase === "question") {
      showQuizAnswer();
      return true;
    }

    state.quizSession.index += 1;
    if (state.quizSession.index < state.quizSession.items.length) {
      showQuizQuestion();
      return true;
    }

    finishQuiz(now);
    return false;
  }

  function maybeStartQuiz(now) {
    if (state.config.quiz_enabled === false) return false;
    if (!state.quiz.length || now < state.nextQuizAt) return false;
    return startQuizBlock(now);
  }

  function livecamImageUrl(now) {
    const base = String(state.config.livecam_url || "").trim();
    if (!base) return "";
    const minRefreshMs = minutes(state.config.livecam_min_refresh_minutes, DEFAULT_CONFIG.livecam_min_refresh_minutes);
    if (!state.livecamUrl || !state.livecamUrl.startsWith(base) || now - state.livecamUrlRefreshedAt >= minRefreshMs) {
      state.livecamUrl = cacheBusted(base);
      state.livecamUrlRefreshedAt = now;
    }
    return state.livecamUrl;
  }

  function maybeShowLivecam(now) {
    if (state.config.livecam_enabled === false) return false;
    if (now < state.nextLivecamAt) return false;
    const image = livecamImageUrl(now);
    if (!image) return false;

    showMessage({
      id: "livecam:greifensee",
      mode: "livecam",
      type: "image",
      image,
      variants: ["Livecam Greifensee"],
      duration_sec: state.config.livecam_duration_seconds
    }, seconds(state.config.livecam_duration_seconds, DEFAULT_CONFIG.livecam_duration_seconds));

    state.nextLivecamAt = now + minutes(state.config.livecam_every_minutes, DEFAULT_CONFIG.livecam_every_minutes);
    return true;
  }

  async function loadContent() {
    const data = await fetchJSON("/api/content", {});

    // Hat sich die ausgelieferte Oberflaeche geaendert, laedt die Seite sich
    // selbst neu. Firefox laeuft hier ausserhalb jeder systemd-Unit, ein
    // Dienste-Neustart nach einem Selbstupdate erreicht ihn also nicht -- ohne
    // das hier zeigte der Rahmen die alte app.js weiter, bis jemand den
    // Rechner neu startet. Siehe app_version() in photoframe_server.py.
    if (data.app_version) {
      if (state.appVersion && state.appVersion !== data.app_version) {
        console.warn(`Neue Oberflaeche (${data.app_version}), lade neu`);
        window.location.reload();
        return;
      }
      state.appVersion = data.app_version;
    }

    // Neuer Inhalt, neue Chance: ein Bild, das vorhin fehlte, ist vielleicht
    // inzwischen synchronisiert.
    brokenImages.clear();
    state.config = { ...DEFAULT_CONFIG, ...(data.config || {}) };
    state.photos = Array.isArray(data.photos) ? data.photos : [];
    state.news = Array.isArray(data.news?.items) ? data.news.items : [];
    state.infoImages = Array.isArray(data.info_images?.items) ? data.info_images.items : [];
    state.quiz = Array.isArray(data.quiz?.items) ? data.quiz.items.map(normalizeQuizItem).filter(Boolean) : [];
    document.documentElement.style.setProperty("--bg", state.config.background || DEFAULT_CONFIG.background);
  }

  function tick() {
    const now = Date.now();
    const priority = activeMessages(true);

    if (priority.length) {
      if (state.mode !== "priority" || now >= state.messageVisibleUntil) {
        showMessage(pickItem(priority), seconds(state.config.priority_rotation_seconds, DEFAULT_CONFIG.priority_rotation_seconds));
      }
      return;
    }

    if (state.mode === "priority") hideMessage();

    if (tickQuiz(now)) return;

    if (["interstitial", "livecam"].includes(state.mode)) {
      if (now >= state.messageVisibleUntil) hideMessage();
      return;
    }

    if (maybeStartQuiz(now)) return;
    if (maybeShowLivecam(now)) return;

    const normalMessages = activeMessages(false);
    if (normalMessages.length && now >= state.nextNormalMessageAt) {
      const dueMessages = normalMessages.filter((item) => {
        const itemEveryMs = minutes(item.every_minutes || state.config.interstitial_every_minutes, DEFAULT_CONFIG.interstitial_every_minutes);
        const lastShown = state.messageShownAt[item.id] || 0;
        return !lastShown || now - lastShown >= itemEveryMs;
      });
      const item = chooseNormalMessage(dueMessages.length ? dueMessages : normalMessages);
      const quietMs = minutes(item?.every_minutes || state.config.interstitial_every_minutes, DEFAULT_CONFIG.interstitial_every_minutes);
      state.nextNormalMessageAt = now + quietMs;
      if (item) state.messageShownAt[item.id] = now;
      showMessage(item, seconds(state.config.interstitial_duration_seconds, DEFAULT_CONFIG.interstitial_duration_seconds));
    }
  }

  els.messageImage.addEventListener("error", () => {
    const src = els.messageImage.getAttribute("src");
    if (!src) return;
    brokenImages.add(src);

    // Steht schon Text auf dem Schirm, bleibt der stehen -- nur das Bild
    // verschwindet. Die Nachricht ist ohne ihr Bild immer noch die
    // Nachricht; sie hier wegzuraeumen hiesse, sie zweimal zu verlieren.
    if (els.messageText.textContent.trim()) {
      console.warn(`Infobild nicht ladbar, zeige nur den Text: ${src}`);
      els.messageLayer.classList.remove("has-image", "image-only");
      els.messageImage.classList.add("hidden");
      els.messageImage.removeAttribute("src");
      window.requestAnimationFrame(fitMessageText);
      return;
    }

    console.warn(`Infobild nicht ladbar, wird uebersprungen: ${src}`);
    hideMessage();
  });

  async function start() {
    await loadContent();
    const now = Date.now();
    state.nextNormalMessageAt = now + minutes(state.config.interstitial_every_minutes, DEFAULT_CONFIG.interstitial_every_minutes);
    state.nextQuizAt = now + minutes(state.config.quiz_every_minutes, DEFAULT_CONFIG.quiz_every_minutes);
    state.nextLivecamAt = now + minutes(state.config.livecam_every_minutes, DEFAULT_CONFIG.livecam_every_minutes);
    showNextPhoto();

    window.setInterval(loadContent, seconds(state.config.content_reload_seconds, DEFAULT_CONFIG.content_reload_seconds));
    window.setInterval(showNextPhoto, seconds(state.config.photo_seconds, DEFAULT_CONFIG.photo_seconds));
    window.setInterval(tick, 1000);
  }

  start();
}());
