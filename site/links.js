/* The addresses every page uses. */
// DOWNLOAD_URL is the installer itself, not a page. The release workflow adds a copy without the version for it.
const DOWNLOAD_URL = 'https://github.com/Sezergumus/kumpanya/releases/latest/download/Kumpanya-Setup.exe';
const SOURCE_URL = 'https://github.com/Sezergumus/kumpanya';

/* ---- What to do with the file ----
   Opens with every download, so that the warning of Windows comes as no surprise. */
const at = (file) => new URL(file, import.meta.url).href;
const arrival = document.createElement('dialog');
arrival.className = 'arrival';
arrival.setAttribute('aria-labelledby', 'arrival-title');
arrival.innerHTML = `<div class="sheet">
  <button type="button" class="close" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14"/></svg></button>
  <h2 id="arrival-title">The crew is on its way</h2>
  <p>Three small steps until the work begins.</p>
  <div class="stairs">
    <div>
      <div class="scene-file" aria-hidden="true"><img src="${at('icon.svg')}" width="64" height="64" alt=""><span>Kumpanya-Setup.exe</span></div>
      <h3>Open the file</h3>
      <p>It is in your downloads. It installs for your user only, without an administrator.</p>
    </div>
    <div>
      <div class="scene-warning" aria-hidden="true"><div><b>Windows protected your PC</b><u>More info</u><i>Run anyway</i></div></div>
      <h3>Get past the guard</h3>
      <p>If Windows shows a blue window, choose <b>More info</b>, then <b>Run anyway</b>.</p>
    </div>
    <div>
      <div class="scene-crew" aria-hidden="true">${['glorp', 'kumpa', 'mumph'].map((name) => `<img src="${at(`art/${name}.webp`)}" width="720" height="600" alt="">`).join('')}</div>
      <h3>Open a project</h3>
      <p>Kumpanya finds the agents you have installed. Pick a folder that uses Git and say what you want built.</p>
    </div>
  </div>
  <p class="why">Why the blue window? The installer is not signed with a certificate yet, so Windows cannot tell who made it. <a href="${at('start/')}#before">What you need</a> <a class="again" href="#">Download again</a></p>
</div>`;
document.body.append(arrival);

for (const el of document.querySelectorAll('[data-download], .again')) {
  if (DOWNLOAD_URL) el.href = DOWNLOAD_URL;
  el.addEventListener('click', (event) => {
    if (!DOWNLOAD_URL) event.preventDefault();
    if (!arrival.open) arrival.showModal();
  });
}
arrival.addEventListener('click', ({ target }) => {
  if (target === arrival || target.closest('.close, a:not(.again)')) arrival.close();
});
// The page behind stays where it is.
arrival.addEventListener('wheel', (event) => { if (event.target === arrival) event.preventDefault(); }, { passive: false });

for (const el of document.querySelectorAll('[data-source]')) {
  if (SOURCE_URL) el.href = SOURCE_URL;
  else el.remove();
}
// A sentence that only makes sense with the link in it.
for (const el of document.querySelectorAll('[data-source-text]')) el.hidden = !SOURCE_URL;
