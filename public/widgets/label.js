/*
 * ICECREAMMUSIC label widget for the partner's site (Tilda: block T123 «HTML-код»).
 *
 *   <div data-icm-label="your-slug" data-show="releases,buttons"></div>
 *   <script src="https://www.icecreammusic.net/widgets/label.js" async></script>
 *
 * data-show: "releases" (released releases with smart links), "buttons" (sign in / sign up), or both.
 * data-theme: "dark" (default) or "light". data-limit: how many releases (default 12).
 */
(function () {
  var ORIGIN = (document.currentScript && new URL(document.currentScript.src).origin) || "https://www.icecreammusic.net";

  function el(tag, style, text) {
    var node = document.createElement(tag);
    if (style) node.setAttribute("style", style);
    if (text) node.textContent = text;
    return node;
  }

  function render(root, data) {
    var light = root.getAttribute("data-theme") === "light";
    var fg = light ? "#111" : "#fff";
    var muted = light ? "rgba(0,0,0,.55)" : "rgba(255,255,255,.6)";
    var card = light ? "rgba(0,0,0,.04)" : "rgba(255,255,255,.06)";
    var show = (root.getAttribute("data-show") || "releases,buttons").split(",");
    var limit = parseInt(root.getAttribute("data-limit") || "12", 10) || 12;
    root.innerHTML = "";
    root.setAttribute("style", "font-family:inherit;color:" + fg);

    if (show.indexOf("buttons") >= 0) {
      var bar = el("div", "display:flex;flex-wrap:wrap;gap:10px;margin:0 0 20px");
      var login = el("a", "display:inline-block;padding:12px 22px;border-radius:14px;text-decoration:none;font-weight:600;background:" + data.accentColor + ";color:#fff", "Войти в кабинет");
      login.href = data.loginUrl;
      bar.appendChild(login);
      if (data.registerUrl) {
        var reg = el("a", "display:inline-block;padding:12px 22px;border-radius:14px;text-decoration:none;font-weight:600;background:" + card + ";color:" + fg, "Стать артистом");
        reg.href = data.registerUrl;
        bar.appendChild(reg);
      }
      root.appendChild(bar);
    }

    if (show.indexOf("releases") >= 0) {
      var grid = el("div", "display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:16px");
      data.releases.slice(0, limit).forEach(function (release) {
        var item = el(release.url ? "a" : "div", "display:block;text-decoration:none;color:inherit;border-radius:16px;overflow:hidden;background:" + card);
        if (release.url) {
          item.href = release.url;
          item.target = "_blank";
          item.rel = "noopener";
        }
        if (release.coverUrl) {
          var img = el("img", "display:block;width:100%;aspect-ratio:1/1;object-fit:cover");
          img.src = release.coverUrl;
          img.alt = release.title;
          img.loading = "lazy";
          item.appendChild(img);
        }
        var text = el("div", "padding:10px 12px");
        text.appendChild(el("div", "font-weight:600;font-size:14px;line-height:1.3", release.title));
        if (release.performer) text.appendChild(el("div", "font-size:12.5px;margin-top:2px;color:" + muted, release.performer));
        item.appendChild(text);
        grid.appendChild(item);
      });
      if (!data.releases.length) grid.appendChild(el("div", "color:" + muted, "Релизы скоро появятся."));
      root.appendChild(grid);
    }
  }

  function mount(root) {
    var slug = root.getAttribute("data-icm-label");
    if (!slug || root.getAttribute("data-icm-ready")) return;
    root.setAttribute("data-icm-ready", "1");
    fetch(ORIGIN + "/api/public/label/" + encodeURIComponent(slug))
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (data) { if (data) render(root, data); })
      .catch(function () {});
  }

  function start() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-icm-label]"), mount);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
