/* Draft preorder placeholder button — no payment processor connected. */
(function () {
  "use strict";
  var btn = document.getElementById("preorder-btn");
  var msg = document.getElementById("preorder-msg");
  if (!btn || !msg) return;
  btn.addEventListener("click", function () {
    msg.hidden = false;
    msg.innerHTML = "<strong>Placeholder checkout:</strong> Preorders are not open yet. This draft page is awaiting final review — no payment was taken and no billing details are collected.";
  });
})();
