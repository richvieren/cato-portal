// profile.js — Profile page orchestrator (Gilded Observatory redesign)

var _snippets = null;

async function loadSnippets() {
  try {
    var res = await fetch('snippets.json');
    if (res.ok) _snippets = await res.json();
  } catch (e) { console.warn('Snippets not loaded:', e); }
}

function findSnippet(section, key1, key2) {
  if (!_snippets) return '';
  if (section === 'welcome') {
    var sunMap = _snippets.welcome ? _snippets.welcome[key1] : null;
    return sunMap ? (sunMap[key2] || '') : '';
  }
  if (section === 'at_a_glance') {
    if (!Array.isArray(_snippets.at_a_glance)) return '';
    var match = _snippets.at_a_glance.find(function(s) { return s.element === key1 && s.modality === key2; });
    return match ? match.text : '';
  }
  if (section === 'money' || section === 'visibility' || section === 'how_you_sell' || section === 'how_you_lead' || section === 'mc_signs' || section === 'moon_signs') {
    var arr = _snippets[section];
    if (!Array.isArray(arr)) return '';
    var m = arr.find(function(s) { return s.sign === key1; });
    return m ? m.text : '';
  }
  if (section === 'question') {
    var rulerData = _snippets.question ? _snippets.question[key1] : null;
    if (!Array.isArray(rulerData)) return '';
    var hm = rulerData.find(function(s) { return s.house == key2; });
    return hm ? hm.text : '';
  }
  if (section === 'retrogrades') {
    if (!Array.isArray(_snippets.retrogrades)) return '';
    var rm = _snippets.retrogrades.find(function(s) { return s.planet === key1 && s.house == key2; });
    return rm ? rm.text : '';
  }
  if (section === 'element_combos') {
    if (!Array.isArray(_snippets.element_combos)) return '';
    var ecm = _snippets.element_combos.find(function(s) { return s.dominant === key1 && s.low === key2; });
    return ecm ? ecm.text : '';
  }
  if (section === 'modality_summaries') {
    if (!Array.isArray(_snippets.modality_summaries)) return '';
    var msm = _snippets.modality_summaries.find(function(s) { return s.modality === key1; });
    return msm ? msm.text : '';
  }
  return '';
}

// ── Generate free profile for existing clients ──────

/**
 * One visible failure state for every chart compute path.
 * Silence is the defect this replaces: the auto-compute paths discarded the
 * error and reloaded, so a failing chart looped forever behind a spinner.
 */
function showChartError(detail) {
  var loading = document.getElementById('generate-loading');
  if (loading) loading.style.display = 'none';
  var host = document.getElementById('profile-locked') || document.body;
  host.style.display = 'block';
  host.innerHTML =
    '<div class="locked-banner">' +
      '<h3>Your Cosmic Profile</h3>' +
      '<p style="color:#c97878;font-size:0.9rem">We could not build your chart just now.</p>' +
      '<p style="color:var(--stone);font-size:0.8rem">' + String(detail || '').slice(0, 160) + '</p>' +
      '<button class="btn btn-primary" style="margin-top:1.5rem" onclick="generateFreeProfile()">Try again</button>' +
      '<p style="color:var(--stone);font-size:0.78rem;margin-top:1rem">If it keeps failing, reply to your welcome email and Cato will sort it.</p>' +
    '</div>';
}

async function generateFreeProfile() {
  var btn = document.getElementById('generate-btn');
  var area = document.getElementById('generate-area');
  var loading = document.getElementById('generate-loading');

  if (area) area.style.display = 'none';
  if (loading) loading.style.display = 'block';

  var session = await getSession();
  if (!session) return;

  var profile = await getProfile();
  if (!profile || !profile.dob) {
    if (area) area.style.display = 'block';
    if (loading) loading.style.display = 'none';
    return;
  }

  var fields = {
    full_name: profile.full_name || session.user.email,
    email: session.user.email,
    dob: profile.dob,
    tob: profile.tob || '',
    city: profile.city || '',
    country: profile.country || '',
  };

  var result = await submitCosmicProfileIntake(session.user.id, fields);
  if (result.error) {
    if (area) { area.style.display = 'block'; area.innerHTML = '<p style="color:#c97878;font-size:0.85rem;margin-top:1rem">Something went wrong. Please try again.</p>' +
      '<button class="btn btn-primary" style="margin-top:1rem" onclick="generateFreeProfile()">Try Again</button>'; }
    if (loading) loading.style.display = 'none';
    return;
  }

  // Reload the page to show the full profile
  window.location.reload();
}

// ── Entrance animation observer ──────────────────────

function setupEntranceObserver() {
  if (!('IntersectionObserver' in window)) {
    // Fallback: show everything immediately
    document.querySelectorAll('.anim-fade-up, .anim-blur-in, .anim-grow, .badge-card__halo-ring, .badge-card__type, .bar-item__fill, .rank-row__bar-fill, .gauge-fill').forEach(function(el) {
      el.classList.add('in');
    });
    return;
  }

  var observer = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');

        // Also trigger child animations within this section
        entry.target.querySelectorAll('.anim-fade-up, .anim-blur-in, .badge-card__halo-ring, .badge-card__type').forEach(function(child) {
          child.classList.add('in');
        });

        // Trigger bar fills within view
        entry.target.querySelectorAll('.bar-item__fill, .rank-row__bar-fill').forEach(function(bar) {
          bar.classList.add('in');
        });

        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.25 });

  // Observe all animatable sections
  document.querySelectorAll('.anim-fade-up, .anim-blur-in, .frost-card, .profile-section, .profile-section--text, .profile-section--tight, .upsell-banner, .stellium-card').forEach(function(el) {
    observer.observe(el);
  });
}

// ── Main profile loader ──────────────────────────────

async function loadProfile(session) {
  var snippetsPromise = loadSnippets();

  document.getElementById('profile-screen').style.display = 'block';
  document.getElementById('user-email').textContent = session.user.email;

  var results = await Promise.all([
    getCosmicProfileGrant(),
    getBlueprintGrant(),
    getTransitGrant(),
    getAstrocartographyGrant(),
    getNumerologyGrant(),
    getNatalChart(),
    getProfile(),
  ]);

  // Index order follows the Promise.all above exactly. Inserting a fetch without
  // moving these shifted chart and profile by one, which is silent: the page still
  // renders, with the wrong object in each variable.
  var cosmicGrant = results[0], blueprintGrant = results[1], transitGrant = results[2];
  var astroGrant = results[3], numerologyGrant = results[4], chart = results[5], profile = results[6];

  var fullName = profile && profile.full_name ? profile.full_name : session.user.email;
  document.getElementById('profile-name').textContent = fullName;

  // ── Priority: reading intake forms come FIRST ──
  // Redirect to intake if: user has a grant with no available_at AND hasn't submitted birth data yet.
  // Users who already submitted (profile.submitted_at exists) skip intake redirects.
  var hasSubmitted = profile && profile.submitted_at;

  var INTAKE_PAGE = {
    blueprint: 'blueprint.html',
    transit_reading: 'transit-reading.html',
    // The later quarters of the transits year. Same page: it works out which
    // quarter is active from her newest grant row. Without these keys the
    // magic link in her quarter form email (?product=transit_q2) matched
    // nothing here and dropped her on the dashboard instead of the form.
    transit_q2: 'transit-reading.html',
    transit_q3: 'transit-reading.html',
    transit_q4: 'transit-reading.html',
    astrocartography: 'astrocartography.html',
    // cosmic_profile has no reading form; its intake is the birth-data form.
    cosmic_profile: 'profile-intake.html',
    numerology: 'numerology.html',
  };
  var GRANT_FOR = {
    blueprint: blueprintGrant,
    transit_reading: transitGrant,
    // getTransitGrant() already returns the ACTIVE quarter, so all four names
    // resolve to the same row: the one she is being asked about.
    transit_q2: transitGrant,
    transit_q3: transitGrant,
    transit_q4: transitGrant,
    astrocartography: astroGrant,
    numerology: numerologyGrant,
  };

  // The product the client was emailed about wins, and this runs OUTSIDE the
  // hasSubmitted guard on purpose. Inside it, the routing only ever helped
  // first-time buyers: a returning client who had filled any intake was never
  // routed to the product they had just bought (2026-09-09). That is the group
  // most likely to buy again. The per-product 'intake' check below is what
  // stops anyone being dragged back into a form they already completed, so the
  // hasSubmitted guard is redundant here and was actively harmful.
  var intent = null;
  try { intent = sessionStorage.getItem('cato_intent_product'); } catch (e) {}
  if (intent) {
    try { sessionStorage.removeItem('cato_intent_product'); } catch (e) {}
    // cosmic_profile has its own state function: it is driven by the stored
    // chart, not by available_at, so blueprintState() would misread it.
    if (intent === 'cosmic_profile') {
      if (cosmicProfileState(cosmicGrant, chart) === 'intake') {
        window.location.href = INTAKE_PAGE.cosmic_profile;
        return;
      }
    } else if (INTAKE_PAGE[intent] && blueprintState(GRANT_FOR[intent], profile) === 'intake') {
      window.location.href = INTAKE_PAGE[intent];
      return;
    }
  }

  // The fallback ordering used to sit behind `if (!hasSubmitted)`. That guard
  // was written to stop the portal guessing a product for a returning client,
  // but it is not a guess: every test below is per-product and fires only when
  // that product has a live grant whose own intake is missing. The client paid
  // for it and has not filled it in. Nothing is being inferred.
  //
  // The guard is what strands combo buyers. Yhonny Atella Rivero bought two
  // readings on 2026-11-18, filled one form, and `submitted_at` went non-null.
  // From then on this block never ran again, so the portal dropped him on the
  // dashboard and his blueprint never started. He believed he was done. Six
  // other clients sat in the same state, the oldest for 79 days, and no alarm
  // can see them: stranded_check.py only watches readings that have an intake
  // stamp. Removing the guard sends a client straight to the next reading they
  // have paid for and not yet filled in, which is where they were going anyway.
  // 2026-11-19.
  {
    var bpState = blueprintState(blueprintGrant, profile);
    if (bpState === 'intake') { window.location.href = 'blueprint.html'; return; }

    var trState = transitState(transitGrant, profile);
    if (trState === 'intake') { window.location.href = 'transit-reading.html'; return; }

    var acState = astrocartographyState(astroGrant, profile);
    if (acState === 'intake') { window.location.href = 'astrocartography.html'; return; }

    // Numerology was missing from this fallback (2026-09-21): a numerology buyer
    // whose link carried no product, or who logged in from the login page, was
    // left on the dashboard to find the card herself.
    if (blueprintState(numerologyGrant, profile) === 'intake') { window.location.href = 'numerology.html'; return; }
  }

  // ── Auto-grant cosmic profile for reading buyers ──
  // Numerology counts as a reading (Richard, 2026-09-21). Without it a
  // numerology-only buyer got the locked "Get your Cosmic Profile" banner and
  // no readings list, so her own reading was invisible on the dashboard.
  var hasReadingGrant = blueprintGrant || transitGrant || astroGrant || numerologyGrant;
  var hasBirthData = profile && profile.dob && profile.city;

  if (hasReadingGrant && !cosmicGrant) {
    var email = session.user.email.toLowerCase();
    // This POST used to be .catch(function(){}) with the grant faked in memory
    // on the next line. The endpoint did not exist for the whole SQLite
    // migration, so every call 404'd, no row was ever written, and the page
    // looked perfectly healthy. Eliza Pelham used the cosmic profile on
    // 2026-09-07 and had no grant row. Use the server's answer, or surface the
    // failure — never invent the grant.
    var grantRes;
    try {
      var res = await fetch('https://api.catovermeulen.com/v2/api/access-grants', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + localStorage.getItem('cato_token'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ product: 'cosmic_profile' }),
      });
      if (!res.ok) {
        console.error('[cosmic-profile] grant failed: HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
        return;
      }
      grantRes = (await res.json()).data;
    } catch (err) {
      console.error('[cosmic-profile] grant request failed:', err);
      return;
    }
    cosmicGrant = grantRes;

    // If they already have birth data, auto-compute chart (no second form needed)
    if (hasBirthData && !chart) {
      var autoRes = await submitCosmicProfileIntake(session.user.id, {
        full_name: profile.full_name || email,
        email: email,
        dob: profile.dob,
        tob: profile.tob || '',
        city: profile.city,
        country: profile.country || '',
      });
      // The return value used to be discarded and the page reloaded regardless.
      // A failed compute left chart null, the reload re-entered this branch and
      // called it again: an invisible reload loop with no error and no alert.
      if (autoRes && autoRes.error) { showChartError(autoRes.error); return; }
      window.location.reload();
      return;
    }
  }

  var state = cosmicProfileState(cosmicGrant, chart);

  // Cosmic profile intake — only for standalone cosmic buyers without birth data
  // Reading buyers with birth data already got auto-computed above
  if (state === 'intake' && !hasBirthData) { window.location.href = 'profile-intake.html'; return; }
  if (state === 'intake' && hasBirthData) {
    // Has birth data but no chart — compute it now
    var intakeRes = await submitCosmicProfileIntake(session.user.id, {
      full_name: profile.full_name || session.user.email,
      email: session.user.email,
      dob: profile.dob,
      tob: profile.tob || '',
      city: profile.city,
      country: profile.country || '',
    });
    if (intakeRes && intakeRes.error) { showChartError(intakeRes.error); return; }
    window.location.reload();
    return;
  }

  if (state === 'locked') {
    var hasBirthData = profile && profile.dob && profile.city;

    if (hasReadingGrant && hasBirthData) {
      // Existing client with birth data — show free generate button
      document.getElementById('profile-locked').style.display = 'block';
      document.getElementById('profile-widgets').style.display = 'none';
      var lockedEl = document.getElementById('profile-locked');
      lockedEl.innerHTML =
        '<div class="locked-banner">' +
          '<h3>Your Cosmic Business Profile</h3>' +
          '<p>Your natal chart data is ready to be visualized. Element balance, business archetype, money style, visibility score, and more.</p>' +
          '<div id="generate-area">' +
            '<button class="btn btn-primary" style="margin-top:1.5rem" id="generate-btn" onclick="generateFreeProfile()">Generate My Profile</button>' +
          '</div>' +
          '<div id="generate-loading" style="display:none;margin-top:2rem">' +
            '<div class="generate-spinner"></div>' +
            '<p style="color:var(--golden);font-size:0.95rem;margin-top:1.2rem">Computing your chart...</p>' +
            '<p style="color:var(--stone);font-size:0.78rem;margin-top:0.4rem">Reading the sky for your birth moment</p>' +
          '</div>' +
        '</div>';
      renderProductSections(blueprintGrant, transitGrant, astroGrant, profile, cosmicGrant, chart, numerologyGrant);
      return;
    }

    // No reading grants, no birth data — show purchase CTA
    document.getElementById('profile-locked').style.display = 'block';
    document.getElementById('profile-widgets').style.display = 'none';
    renderProductSections(blueprintGrant, transitGrant, astroGrant, profile, cosmicGrant, chart, numerologyGrant);
    return;
  }

  document.getElementById('profile-locked').style.display = 'none';
  document.getElementById('profile-widgets').style.display = 'block';

  await snippetsPromise;
  var cd = new ChartData(chart);
  var big3 = cd.getBig3();

  // ── Hero big-3 line ──
  if (big3.sun && big3.moon && big3.rising) {
    var lineEl = document.getElementById('profile-big3-line');
    if (lineEl) {
      lineEl.innerHTML =
        '<span>' + big3.sun.sign.toUpperCase() + '&nbsp;SUN</span>' +
        '<span class="profile-hero__dot">\u00B7</span>' +
        '<span>' + big3.moon.sign.toUpperCase() + '&nbsp;MOON</span>' +
        '<span class="profile-hero__dot">\u00B7</span>' +
        '<span>' + big3.rising.sign.toUpperCase() + '&nbsp;RISING</span>';
    }
  }

  // ── Big 3 cards ──
  renderBig3('w-big3', cd);

  // ── Chart Ruler ──
  renderChartRuler('w-chart-ruler', cd);

  // ── Midheaven Pill ──
  renderMidheavenPill('w-midheaven', cd);

  // ── Welcome text ──
  if (big3.sun && big3.rising) {
    renderTextSection('t-welcome', findSnippet('welcome', big3.sun.sign, big3.rising.sign), { label: 'WELCOME' });
  }

  // ── Chart Wheel ──
  renderChartWheel('w-chart-wheel', cd);
  // Set client name in wheel center
  var wheelContainer = document.getElementById('w-chart-wheel');
  if (wheelContainer && wheelContainer._setCenterName) {
    wheelContainer._setCenterName(fullName);
  }

  // ── Chart Snapshot ──
  renderElementBalance('w-elements', cd);
  renderModalitySplit('w-modality', cd);
  renderArchetype('w-archetype', cd);
  renderHemisphereBalance('w-hemispheres', cd);

  // ── Moon Nourishment ──
  if (big3.moon) {
    renderTextSection('t-moon', findSnippet('moon_signs', big3.moon.sign), { label: 'WHAT NOURISHES YOU' });
  }

  // ── At a Glance text ──
  renderTextSection('t-at-a-glance', findSnippet('at_a_glance', cd.getDominantElement(), cd.getDominantModality()), { label: 'AT A GLANCE' });

  // ── Business Lens ──
  var biz = cd.getBusinessLens();

  renderMoneyStyle('w-money-style', cd);
  renderVisibilityMeter('w-visibility', cd);

  // Biz text blocks with left-border treatment
  var secondSign = biz.money.second.house ? biz.money.second.house.sign : '';
  renderBizText('t-money', 'ON MONEY', findSnippet('money', secondSign));

  var mcSign = biz.visibility.mc ? biz.visibility.mc.sign : '';
  renderBizText('t-visibility', 'ON VISIBILITY', findSnippet('visibility', mcSign));

  // ── MC Career Destiny ──
  if (mcSign) {
    renderBizText('t-mc-destiny', 'CAREER DESTINY', findSnippet('mc_signs', mcSign));
  }

  renderSalesStyle('w-sales-style', cd);
  renderLeadershipStyle('w-leadership-style', cd);

  var mercSign = biz.communication.mercury ? biz.communication.mercury.sign : '';
  renderBizText('t-sales', 'ON SELLING', findSnippet('how_you_sell', mercSign));

  var sunSign = biz.leadership.sun ? biz.leadership.sun.sign : '';
  renderBizText('t-leadership', 'ON LEADING', findSnippet('how_you_lead', sunSign));

  // ── House Cusps (2nd, 6th, 10th) ──
  renderHouseCusps('w-house-cusps', cd, _snippets);

  // ── Planet Ranking + Retrogrades ──
  renderPlanetRanking('w-planet-ranking', cd);
  renderRetrogrades('w-retrogrades', cd, _snippets);

  // ── Stellium ──
  renderStelliums('w-stelliums', cd, _snippets);

  // ── The Question text ──
  var ruler = cd.getChartRuler();
  if (ruler) {
    renderTextSection('t-question', findSnippet('question', ruler.planet, ruler.house), { label: 'THE QUESTION', italic: true });
  }

  // ── Purchased readings at top ──
  renderPurchasedReadingsTop(blueprintGrant, transitGrant, astroGrant, profile, numerologyGrant);

  // ── Upsell CTAs (conditional) ──
  var upsellMid = document.getElementById('section-upsell-mid');
  var ctaSection = document.getElementById('section-cta');

  if (!blueprintGrant) {
    // No blueprint — sell Blueprint in both spots
    if (upsellMid) {
      upsellMid.style.display = '';
      upsellMid.innerHTML =
        '<div class="frost-card" style="text-align:center;padding:2.5rem 2rem">' +
          '<div class="upsell-label">GO DEEPER</div>' +
          '<p style="color:var(--stone);font-size:0.92rem;line-height:1.75;max-width:480px;margin:0.8rem auto 1.5rem">This profile is your starting point. The Category of One Blueprint maps your full chart to your business strategy. Personally read by Cato.</p>' +
          '<a href="https://catovermeulen.com/category-of-one" class="btn btn-primary">BOOK THE BLUEPRINT \u00B7 $197</a>' +
        '</div>';
    }
    if (ctaSection) {
      ctaSection.style.display = '';
      ctaSection.querySelector('.btn').textContent = 'BOOK THE BLUEPRINT \u00B7 $197';
    }
  } else if (!transitGrant) {
    // Has blueprint, no transits — sell Transits in both spots
    if (upsellMid) {
      upsellMid.style.display = '';
      upsellMid.innerHTML =
        '<div class="frost-card" style="text-align:center;padding:2.5rem 2rem">' +
          '<div class="upsell-label">TIMING IS EVERYTHING</div>' +
          '<p style="color:var(--stone);font-size:0.92rem;line-height:1.75;max-width:480px;margin:0.8rem auto 1.5rem">You know your chart. Now learn when to move. The Transits Reading maps your next 3 months of planetary activity to your launches, pricing windows & the exact weeks to sell. Personally read by Cato.</p>' +
          '<a href="https://catovermeulen.com/transits-reading" class="btn btn-primary">BOOK THE TRANSITS READING \u00B7 $97</a>' +
        '</div>';
    }
    if (ctaSection) {
      ctaSection.style.display = '';
      ctaSection.querySelector('h3').textContent = 'Know when to move';
      ctaSection.querySelector('p').textContent = 'You know your chart. Now learn when to move. The Transits Reading maps your next 3 months of planetary activity to your business timing.';
      ctaSection.querySelector('.btn').textContent = 'BOOK THE TRANSITS READING \u00B7 $97';
      ctaSection.querySelector('.btn').href = 'https://catovermeulen.com/transits-reading';
    }
  } else {
    // Has both — hide both CTAs
    if (upsellMid) upsellMid.style.display = 'none';
    if (ctaSection) ctaSection.style.display = 'none';
  }

  // ── Footer ──
  var footerEl = document.getElementById('profile-footer');
  if (footerEl) {
    footerEl.innerHTML =
      '<div class="profile-footer__top">' +
        '<span>\u00A9 Cato Vermeulen \u2014 Business Astrology</span>' +
      '</div>' +
      '<div class="profile-footer__vieren">' +
        '<a href="https://vieren.studio" target="_blank" rel="noopener">' +
          '<img src="builtbyvieren.png" alt="Built by Vieren" class="profile-footer__vieren-logo">' +
        '</a>' +
      '</div>';
  }

  // ── Entrance animations ──
  // Small delay to let DOM paint
  requestAnimationFrame(function() {
    setupEntranceObserver();
  });
}
