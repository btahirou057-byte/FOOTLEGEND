// =====================================================================
//  PUBLICITÉ (Google AdMob) : une bannière en bas du MENU uniquement.
//  Jamais pendant un match. Ne fait rien dans un navigateur : le plugin
//  n'existe que dans l'application Android (Capacitor).
// =====================================================================

const BANNER_AD_UNIT_ID = 'ca-app-pub-2609581421896510/7900842487';

const plugin = () => window.Capacitor?.Plugins?.AdMob || null;
let ready = null;

async function init() {
  const AdMob = plugin();
  if (!AdMob) return false;
  try {
    await AdMob.initialize({});
    // Message de consentement exigé par Google pour les utilisateurs européens
    const info = await AdMob.requestConsentInfo();
    if (info.isConsentFormAvailable && info.status === 'REQUIRED') {
      await AdMob.showConsentForm();
    }
  } catch (err) {
    console.warn('AdMob :', err);
  }
  return true;
}

/** Affiche la bannière en bas du menu. */
export async function showMenuBanner() {
  const AdMob = plugin();
  if (!AdMob) return;
  ready = ready || init();
  if (!(await ready)) return;
  try {
    // Hauteur réelle de la bannière (en pixels CSS) pour laisser la place en bas du menu
    AdMob.addListener?.('bannerAdSizeChanged', size => {
      const h = Math.round(size?.height || 0);
      if (h > 0) document.documentElement.style.setProperty('--ad-h', h + 'px');
    });
    await AdMob.showBanner({
      adId: BANNER_AD_UNIT_ID,
      adSize: 'ADAPTIVE_BANNER',
      position: 'BOTTOM_CENTER',
      margin: 0
    });
    document.body.classList.add('ad-on');
  } catch (err) {
    console.warn('AdMob bannière :', err);
  }
}

/** Retire la bannière (au lancement d'un match). */
export async function removeBanner() {
  document.body.classList.remove('ad-on');
  const AdMob = plugin();
  if (!AdMob) return;
  try { await AdMob.removeBanner(); } catch { /* pas de bannière affichée */ }
}
