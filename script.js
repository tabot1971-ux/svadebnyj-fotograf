/* =========================================================
   Свадебный фотограф — интерактив
   ========================================================= */

document.documentElement.classList.add("js");

/* Замените на свой URL из Google Apps Script (если используете другую таблицу). */
const LEADS_ENDPOINT = "https://script.google.com/macros/s/AKfycbykCMXQPuaHbrrCsNne_CthAWeiIntAiko3jYZz0uDUSK9GOULeikwPWZ540E81xSJWbg/exec";

const header = document.getElementById("siteHeader");
const burger = document.getElementById("burger");
const nav = document.getElementById("mainNav");
const body = document.body;

/* ---------- Шапка, прогресс чтения, активный раздел, мобильная панель ---------- */
const progressBar = document.getElementById("progressBar");
const mobileCta = document.getElementById("mobileCta");
const contactSection = document.getElementById("contact");
const navLinks = nav ? Array.from(nav.querySelectorAll('a[href^="#"]:not(.nav__cta)')) : [];
const navSections = navLinks.map((link) => document.querySelector(link.getAttribute("href")));

const updateActiveNav = () => {
  const probe = window.innerHeight * 0.4;
  let current = -1;
  navSections.forEach((section, index) => {
    if (section && section.getBoundingClientRect().top <= probe) current = index;
  });
  navLinks.forEach((link, index) => {
    const active = index === current;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  });
};

const updateMobileCta = () => {
  if (!mobileCta) return;
  const pastHero = window.scrollY > window.innerHeight * 0.55;
  const rect = contactSection?.getBoundingClientRect();
  const contactOnScreen = rect ? rect.top < window.innerHeight * 0.9 && rect.bottom > 80 : false;
  mobileCta.classList.toggle("is-visible", pastHero && !contactOnScreen);
};

const onScroll = () => {
  if (header) header.classList.toggle("is-scrolled", window.scrollY > 8);
  if (progressBar) {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const percent = max > 0 ? (window.scrollY / max) * 100 : 0;
    progressBar.style.width = Math.min(100, Math.max(0, percent)) + "%";
  }
  updateActiveNav();
  updateMobileCta();
};
onScroll();
window.addEventListener("scroll", onScroll, { passive: true });
window.addEventListener("resize", onScroll);

/* ---------- Мобильное меню ---------- */
let lastFocused = null;

const setNavOpen = (open) => {
  if (!burger || !nav) return;
  body.classList.toggle("nav-open", open);
  header.classList.toggle("nav-open", open);
  burger.setAttribute("aria-expanded", String(open));
  burger.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");

  if (open) {
    lastFocused = document.activeElement;
    window.setTimeout(() => {
      const first = nav.querySelector("a");
      if (first) first.focus({ preventScroll: true });
    }, 120);
  } else if (lastFocused instanceof HTMLElement) {
    lastFocused.focus({ preventScroll: true });
  }
};

if (burger) {
  burger.addEventListener("click", () => {
    setNavOpen(burger.getAttribute("aria-expanded") !== "true");
  });
}
if (nav) {
  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setNavOpen(false));
  });
}
window.addEventListener("resize", () => {
  if (window.innerWidth > 900 && body.classList.contains("nav-open")) setNavOpen(false);
});

/* ---------- Появление блоков при скролле ---------- */
const revealItems = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });
  revealItems.forEach((item) => observer.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("is-visible"));
}

/* ---------- Запасной фон, если фото не загрузилось ---------- */
document.querySelectorAll(".image-frame img").forEach((img) => {
  const markFallback = () => img.closest(".image-frame")?.classList.add("is-fallback");
  if (img.complete && img.naturalWidth === 0) markFallback();
  img.addEventListener("error", markFallback);
});

/* ---------- Лайтбокс галереи ---------- */
const galleryItems = Array.from(document.querySelectorAll("[data-lightbox]"));
const lightbox = document.getElementById("lightbox");
const lightboxImg = document.getElementById("lightboxImg");
const lightboxCaption = document.getElementById("lightboxCaption");
const lightboxClose = document.getElementById("lightboxClose");
const lightboxPrev = document.getElementById("lightboxPrev");
const lightboxNext = document.getElementById("lightboxNext");
let currentPhoto = 0;
let lightboxTrigger = null;

const renderPhoto = (index) => {
  const item = galleryItems[index];
  if (!item || !lightboxImg) return;
  currentPhoto = index;
  const source = item.dataset.full || item.querySelector("img")?.src || "";
  lightboxImg.src = source;
  lightboxImg.alt = item.querySelector("img")?.alt || "";
  const title = item.querySelector("h3")?.textContent.trim() || "";
  const description = item.querySelector("figcaption p")?.textContent.trim() || "";
  const customCaption = (item.dataset.caption || "").trim();
  if (lightboxCaption) {
    lightboxCaption.textContent = customCaption || [title, description].filter(Boolean).join(" — ");
  }
};

const openLightbox = (index, trigger) => {
  if (!lightbox) return;
  lightboxTrigger = trigger || null;
  renderPhoto(index);
  lightbox.classList.add("is-open");
  lightbox.setAttribute("aria-hidden", "false");
  body.classList.add("lightbox-open");
  lightboxClose?.focus({ preventScroll: true });
  window.requestAnimationFrame(() => lightboxClose?.focus({ preventScroll: true }));
};

const closeLightbox = () => {
  if (!lightbox || !lightbox.classList.contains("is-open")) return;
  lightbox.classList.remove("is-open");
  lightbox.setAttribute("aria-hidden", "true");
  body.classList.remove("lightbox-open");
  if (lightboxTrigger instanceof HTMLElement) lightboxTrigger.focus({ preventScroll: true });
};

galleryItems.forEach((item, index) => {
  item.addEventListener("click", () => openLightbox(index, item));
  item.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openLightbox(index, item);
    }
  });
});
lightboxClose?.addEventListener("click", closeLightbox);
lightboxPrev?.addEventListener("click", () => renderPhoto((currentPhoto - 1 + galleryItems.length) % galleryItems.length));
lightboxNext?.addEventListener("click", () => renderPhoto((currentPhoto + 1) % galleryItems.length));
lightbox?.addEventListener("click", (event) => { if (event.target === lightbox) closeLightbox(); });

const cycleFocus = (event, items) => {
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!items.includes(active)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
};

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (lightbox?.classList.contains("is-open")) closeLightbox();
    else if (body.classList.contains("nav-open")) setNavOpen(false);
  }
  if (lightbox?.classList.contains("is-open")) {
    if (event.key === "ArrowLeft") renderPhoto((currentPhoto - 1 + galleryItems.length) % galleryItems.length);
    if (event.key === "ArrowRight") renderPhoto((currentPhoto + 1) % galleryItems.length);
  }
  if (event.key === "Tab") {
    if (lightbox?.classList.contains("is-open")) {
      cycleFocus(event, [lightboxClose, lightboxPrev, lightboxNext].filter(Boolean));
    } else if (body.classList.contains("nav-open") && nav) {
      cycleFocus(event, [...nav.querySelectorAll("a"), burger].filter(Boolean));
    }
  }
});

/* ---------- Форма заявки ---------- */
const form = document.getElementById("leadForm");
const formSuccess = document.getElementById("formSuccess");
const formError = document.getElementById("formError");
const resetButton = document.getElementById("resetForm");
const nameInput = document.getElementById("fieldName");
const phoneInput = document.getElementById("fieldPhone");
const dateInput = document.getElementById("fieldDate");
const timeInput = document.getElementById("fieldTime");
const consentInput = document.getElementById("fieldConsent");
const consentLabel = consentInput?.closest(".consent");
const consentError = document.querySelector('[data-error-for="consent"]');
const packageInput = document.getElementById("fieldPackage");
const packageBox = document.getElementById("formPackage");
const packageName = document.getElementById("formPackageName");
const packageClear = document.getElementById("formPackageClear");
const packageButtons = document.querySelectorAll("[data-package]");
let selectedPackage = "";
let selectedPackagePrice = "";

const setPackage = (name, price = "") => {
  selectedPackage = name || "";
  selectedPackagePrice = price || "";
  if (packageInput) packageInput.value = selectedPackage;
  if (packageName) {
    packageName.textContent = selectedPackage + (selectedPackagePrice ? " · " + selectedPackagePrice : "");
  }
  if (packageBox) packageBox.hidden = !selectedPackage;
};

packageButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setPackage(button.dataset.package || "", button.dataset.packagePrice || "");
  });
});
packageClear?.addEventListener("click", () => setPackage(""));

const phoneDigits = (value) => {
  let digits = (value || "").replace(/\D/g, "");
  if (digits.startsWith("8")) digits = "7" + digits.slice(1);
  return digits.startsWith("7") ? digits : "7" + digits;
};

const formatPhone = (value) => {
  const digits = phoneDigits(value).slice(1, 11);
  let out = "+7";
  if (digits.length > 0) out += " (" + digits.slice(0, 3);
  if (digits.length >= 3) out += ")";
  if (digits.length > 3) out += " " + digits.slice(3, 6);
  if (digits.length > 6) out += "-" + digits.slice(6, 8);
  if (digits.length > 8) out += "-" + digits.slice(8, 10);
  return out;
};

if (phoneInput) {
  phoneInput.addEventListener("input", () => {
    phoneInput.value = formatPhone(phoneInput.value);
    phoneInput.closest(".field")?.classList.remove("is-invalid");
  });
}
[nameInput, dateInput, timeInput].forEach((input) => {
  input?.addEventListener("input", () => input.closest(".field")?.classList.remove("is-invalid"));
});
consentInput?.addEventListener("change", () => {
  consentLabel?.classList.remove("is-invalid");
  consentError?.classList.remove("is-visible");
});

const validateForm = () => {
  let valid = true;
  const checks = [
    [nameInput, (nameInput?.value || "").trim().length >= 2],
    [phoneInput, phoneDigits(phoneInput?.value || "").length === 11],
    [dateInput, Boolean((dateInput?.value || "").trim())],
    [timeInput, Boolean((timeInput?.value || "").trim())]
  ];
  checks.forEach(([input, ok]) => {
    const field = input?.closest(".field");
    field?.classList.toggle("is-invalid", !ok);
    if (!ok) valid = false;
  });

  const consentOk = Boolean(consentInput?.checked);
  consentLabel?.classList.toggle("is-invalid", !consentOk);
  consentError?.classList.toggle("is-visible", !consentOk);
  if (!consentOk) valid = false;

  return valid;
};

/* ---------- Отправка заявки ----------
   Сначала пробуем fetch (3 попытки с паузами). Если сеть/прокси блокирует
   fetch, используем navigator.sendBeacon — он тоже отправляет POST без CORS
   и честно сообщает, удалось ли поставить запрос в очередь. */
const sendViaFetch = async (payload) => {
  const attempts = 3;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await fetch(LEADS_ENDPOINT, {
        method: "POST",
        mode: "no-cors",
        cache: "no-store",
        body: payload
      });
      return true;
    } catch (error) {
      if (attempt === attempts) {
        console.warn("fetch недоступен, пробуем резервный способ:", error);
        return false;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 700 * attempt));
    }
  }
  return false;
};

const sendViaBeacon = (payload) => {
  if (typeof navigator.sendBeacon !== "function") return false;
  try {
    const body = new Blob([payload.toString()], {
      type: "application/x-www-form-urlencoded;charset=UTF-8"
    });
    return navigator.sendBeacon(LEADS_ENDPOINT, body);
  } catch (error) {
    console.warn("sendBeacon недоступен:", error);
    return false;
  }
};

const sendLead = async (payload) => {
  if (!LEADS_ENDPOINT) return false;
  const sent = await sendViaFetch(payload);
  if (sent) return true;
  console.warn("Переходим на резервную отправку через sendBeacon");
  return sendViaBeacon(payload);
};

if (form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.dataset.busy === "true") return;
    if (!validateForm()) {
      const firstInvalid = form.querySelector(".field.is-invalid input")
        || (consentLabel?.classList.contains("is-invalid") ? consentInput : null);
      firstInvalid?.focus();
      return;
    }

    const submit = form.querySelector('button[type="submit"]');
    const originalHTML = submit.innerHTML;
    form.dataset.busy = "true";
    submit.disabled = true;
    submit.textContent = "Отправляем...";
    if (formError) formError.hidden = true;

    const payload = new URLSearchParams({
      phone: phoneDigits(phoneInput.value),
      source: "wedding-landing",
      page: window.location.href,
      comment: "Имя: " + nameInput.value.trim()
        + " | Удобная дата звонка: " + dateInput.value.trim()
        + " | Удобное время звонка: " + timeInput.value.trim()
        + (selectedPackage ? " | Пакет: " + selectedPackage + (selectedPackagePrice ? " (" + selectedPackagePrice + ")" : "") : ""),
      consent: consentInput?.checked ? "yes" : "no"
    });

    try {
      const sent = await sendLead(payload);
      if (!sent) throw new Error("Не удалось отправить заявку ни одним из способов");
      form.hidden = true;
      if (formSuccess) formSuccess.hidden = false;
    } catch (error) {
      if (formError) formError.hidden = false;
      console.error("Ошибка отправки заявки:", error);
    } finally {
      form.dataset.busy = "false";
      submit.disabled = false;
      submit.innerHTML = originalHTML;
    }
  });
}

if (resetButton) {
  resetButton.addEventListener("click", () => {
    if (form) {
      form.reset();
      form.querySelectorAll(".field").forEach((field) => field.classList.remove("is-invalid"));
      consentLabel?.classList.remove("is-invalid");
      consentError?.classList.remove("is-visible");
      setPackage("");
      form.hidden = false;
    }
    if (formSuccess) formSuccess.hidden = true;
    nameInput?.focus();
  });
}

/* ---------- Год в подвале ---------- */
const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();
