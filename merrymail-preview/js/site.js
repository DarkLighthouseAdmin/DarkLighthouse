(function () {
  var header = document.querySelector(".site-header");
  var toggle = document.querySelector("[data-nav-toggle]");
  if (toggle && header) {
    toggle.addEventListener("click", function () {
      var open = header.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  function bindThumbs() {
    var thumbs = document.querySelectorAll(".thumbs button[data-full]");
    var stage = document.getElementById("stage-image");
    thumbs.forEach(function (btn) {
      btn.addEventListener("click", function () {
        thumbs.forEach(function (b) {
          b.classList.remove("is-active");
          b.setAttribute("aria-pressed", "false");
        });
        btn.classList.add("is-active");
        btn.setAttribute("aria-pressed", "true");
        if (stage) {
          stage.src = btn.getAttribute("data-full");
          var img = btn.querySelector("img");
          if (img && img.getAttribute("alt")) stage.alt = img.getAttribute("alt");
        }
      });
    });
  }
  bindThumbs();

  function productIdFromQuery(fallback) {
    var params = new URLSearchParams(window.location.search);
    var id = params.get("id") || fallback || window.MMDC_DEFAULT_ID || "tinsel-tangle";
    var catalog = window.MMDC_PRODUCTS || {};
    if (!catalog[id]) id = window.MMDC_DEFAULT_ID || "tinsel-tangle";
    return { id: id, product: catalog[id] };
  }

  function productHref(id) {
    if (id === "tinsel-tangle") return "product-tinsel-tangle.html";
    return "product.html?id=" + encodeURIComponent(id);
  }

  function singleIncludes() {
    return [
      "5 high-resolution JPG files, 300 DPI, ready to print",
      "<span class=\"ratio\">2:3 ratio</span> — 4×6, 8×12, 12×18, 16×24, 20×30, 24×36 in",
      "<span class=\"ratio\">3:4 ratio</span> — 6×8, 9×12, 12×16, 18×24 in",
      "<span class=\"ratio\">4:5 ratio</span> — 4×5, 8×10, 16×20 in",
      "<span class=\"ratio\">11×14</span> — prints exactly 11×14 in",
      "<span class=\"ratio\">ISO</span> — 5×7 in, A5, A4, A3, A2, A1"
    ];
  }

  function fillProductPage() {
    if (!document.body.hasAttribute("data-dynamic-product")) return;
    var found = productIdFromQuery("ornament");
    var p = found.product;
    if (!p) return;
    var id = found.id;

    document.title = p.title + " — Merry Mail Design Co";
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute("content", "A product-page mockup for " + p.title + ". Not a live listing.");

    var crumbCol = document.getElementById("crumb-collection");
    if (crumbCol) {
      crumbCol.textContent = p.collection;
      crumbCol.setAttribute("href", "index.html#" + p.collectionHash);
    }
    var crumbName = document.getElementById("crumb-name");
    if (crumbName) crumbName.textContent = p.crumb;

    var navLinks = document.querySelectorAll(".site-nav a");
    navLinks.forEach(function (a) {
      var hash = (a.getAttribute("href") || "").split("#")[1];
      if (hash && hash === p.collectionHash) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });

    var thumbs = document.querySelector(".thumbs");
    var stage = document.getElementById("stage-image");
    if (thumbs && p.images && p.images.length) {
      thumbs.innerHTML = p.images.map(function (img, i) {
        return '<button type="button"' + (i === 0 ? ' class="is-active"' : "") +
          ' data-full="' + img.src + '" aria-pressed="' + (i === 0 ? "true" : "false") + '">' +
          '<img src="' + img.src + '" alt="' + img.alt.replace(/"/g, "&quot;") + '"></button>';
      }).join("");
      if (stage) {
        stage.src = p.images[0].src;
        stage.alt = p.images[0].alt;
      }
      bindThumbs();
    }

    var eyebrow = document.getElementById("product-eyebrow");
    if (eyebrow) eyebrow.textContent = p.collection + " · Printable wall art";
    var title = document.getElementById("product-title");
    if (title) title.textContent = p.title;
    var price = document.getElementById("product-price");
    if (price) price.textContent = p.price;
    var blurb = document.getElementById("product-blurb");
    if (blurb) blurb.textContent = p.blurb;

    document.querySelectorAll("[data-buy-link]").forEach(function (a) {
      a.setAttribute("href", "cart.html?id=" + encodeURIComponent(id));
    });

    var includeList = document.getElementById("include-list");
    if (includeList) {
      var items = p.kind === "bundle" && p.bundleIncludes
        ? p.bundleIncludes.concat(singleIncludes().slice(1))
        : singleIncludes();
      includeList.innerHTML = items.map(function (item) { return "<li>" + item + "</li>"; }).join("");
    }

    var related = document.getElementById("related-grid");
    var catalog = window.MMDC_PRODUCTS || {};
    if (related && p.related) {
      related.innerHTML = p.related.map(function (rid) {
        var r = catalog[rid];
        if (!r) return "";
        var img = r.images[0];
        return '<a class="product-card" href="' + productHref(rid) + '">' +
          '<div class="img-wrap"><img src="' + img.src + '" alt="' + img.alt.replace(/"/g, "&quot;") + '"></div>' +
          '<div class="meta"><h3>' + r.title + '</h3><p class="price">' + r.price + '</p></div></a>';
      }).join("");
    }
  }

  function fillCartPage() {
    if (!document.body.hasAttribute("data-dynamic-cart")) return;
    var found = productIdFromQuery("tinsel-tangle");
    var p = found.product;
    if (!p) return;
    var id = found.id;
    var art = p.images[p.images.length - 1] || p.images[0];
    var img = document.getElementById("cart-image");
    if (img && art) {
      img.src = art.src;
      img.alt = art.alt;
    }
    var title = document.getElementById("cart-title");
    if (title) {
      title.textContent = p.title;
      title.setAttribute("href", productHref(id));
    }
    document.querySelectorAll("[data-cart-price]").forEach(function (el) {
      el.textContent = p.price + (el.getAttribute("data-cart-price") === "total" && !/\.00$/.test(p.price) ? ".00" : "");
    });
    var pay = document.getElementById("pay-link");
    if (pay) {
      pay.setAttribute("href", "thanks.html?id=" + encodeURIComponent(id));
      var amount = p.price.indexOf(".") >= 0 ? p.price : p.price + ".00";
      pay.textContent = "Pay " + amount + " — mockup only";
    }
  }

  function fillEmailPage() {
    if (!document.body.hasAttribute("data-dynamic-email")) return;
    var found = productIdFromQuery("tinsel-tangle");
    var p = found.product;
    if (!p) return;
    var art = p.images[p.images.length - 1] || p.images[0];
    document.title = "Your prints are ready — Merry Mail Design Co";
    var subject = document.getElementById("mail-subject");
    if (subject) subject.textContent = "Your prints are ready — " + p.title;
    var named = document.querySelectorAll("[data-email-title]");
    named.forEach(function (el) { el.textContent = p.title; });
    var img = document.getElementById("mail-image");
    if (img && art) {
      img.src = art.src;
      img.alt = art.alt;
    }
    var price = document.getElementById("mail-price");
    if (price) {
      var amount = p.price.indexOf(".") >= 0 ? p.price : p.price + ".00";
      var files = p.kind === "bundle" ? "A set of JPG files · 300 DPI · 20+ frame sizes" : "5 JPG files · 300 DPI · 20+ frame sizes";
      price.innerHTML = "Order #MM-1042 · " + amount + "<br>" + files;
    }
    var back = document.getElementById("mail-back");
    if (back) back.setAttribute("href", productHref(found.id));
  }

  fillProductPage();
  fillCartPage();
  fillEmailPage();

  document.querySelectorAll("form[data-mock-form]").forEach(function (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var success = form.querySelector(".form-success");
      if (success) {
        success.classList.add("is-visible");
        form.classList.add("is-done");
        success.focus && success.focus();
      }
    });
  });

  var downloadBtn = document.querySelector("[data-mock-download]");
  if (downloadBtn) {
    downloadBtn.addEventListener("click", function (e) {
      e.preventDefault();
      var msg = document.getElementById("download-msg");
      if (msg) msg.classList.add("is-visible");
    });
  }
})();
