/*
 * Shared site renderer: used by the server (published sites, previews) and by
 * the browser editor (live preview). Turns site JSON into a full HTML page.
 *
 * Site JSON shape:
 * {
 *   seo:   { title, description },
 *   theme: { primary, background, surface, text, muted, headingFont, bodyFont, radius, customCss },
 *   pages: [ { id, slug, title, blocks: [ { id, type, props } ] } ]   // slug '' = home
 * }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SiteRenderer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- helpers ----------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  function safeUrl(u) {
    u = String(u == null ? '' : u).trim();
    if (!u) return '';
    if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(u)) return u;
    if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(u)) return u;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(u)) return 'https://' + u;
    return '';
  }

  // Internal links ("/about") get rewritten for previews served under a path prefix.
  function link(u, ctx) {
    const url = safeUrl(u);
    if (!url) return '#';
    if (url[0] === '/' && url[1] !== '/' && ctx.base !== '/') return ctx.base + url.slice(1);
    return url;
  }

  // Minimal formatting: **bold**, *italic*, [text](url), line breaks, blank-line paragraphs.
  function inline(text, ctx) {
    let s = esc(text);
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*(.+?)\*/g, '<em>$1</em>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
      const raw = u.replace(/&amp;/g, '&');
      return '<a href="' + esc(link(raw, ctx)) + '">' + t + '</a>';
    });
    return s.replace(/\n/g, '<br>');
  }
  function rich(text, ctx) {
    return String(text || '')
      .split(/\n\s*\n/)
      .filter((p) => p.trim())
      .map((p) => '<p>' + inline(p.trim(), ctx) + '</p>')
      .join('');
  }

  const lines = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const list = (v) => (Array.isArray(v) ? v : []);

  function img(src, alt, cls) {
    const u = safeUrl(src);
    if (!u) return '<div class="ph ' + (cls || '') + '" role="img" aria-label="' + esc(alt || 'Image') + '"></div>';
    return '<img class="' + (cls || '') + '" src="' + esc(u) + '" alt="' + esc(alt || '') + '" loading="lazy">';
  }

  function btn(text, href, ctx, variant) {
    if (!text) return '';
    return '<a class="btn ' + (variant || '') + '" href="' + esc(link(href, ctx)) + '">' + esc(text) + '</a>';
  }

  function heading(p, ctx) {
    let h = '';
    if (p.heading) h += '<h2 class="sec-title">' + inline(p.heading, ctx) + '</h2>';
    if (p.subheading) h += '<p class="sec-sub">' + inline(p.subheading, ctx) + '</p>';
    return h ? '<div class="sec-head">' + h + '</div>' : '';
  }

  function section(p, inner, extraClass) {
    const bg = p.bg || 'default';
    return '<section class="sec bg-' + esc(bg) + ' ' + (extraClass || '') + '"><div class="wrap">' + inner + '</div></section>';
  }

  // ---------- field schema shortcuts ----------
  const F = {
    text: (key, label) => ({ key, label, type: 'text' }),
    area: (key, label) => ({ key, label, type: 'textarea' }),
    image: (key, label) => ({ key, label: label || 'Image', type: 'image' }),
    select: (key, label, options) => ({ key, label, type: 'select', options }),
    items: (key, label, itemFields, newItem) => ({ key, label, type: 'list', itemFields, newItem }),
  };
  const BG = F.select('bg', 'Background', [
    ['default', 'Default'], ['alt', 'Subtle'], ['primary', 'Brand color'], ['dark', 'Dark'],
  ]);
  const COLS = F.select('columns', 'Columns', [['2', '2'], ['3', '3'], ['4', '4']]);

  // ---------- blocks ----------
  const BLOCKS = {
    navbar: {
      label: 'Navigation bar',
      icon: '☰',
      fields: [
        F.text('brand', 'Brand name'),
        F.image('logo', 'Logo (optional)'),
        F.text('ctaText', 'Button text'),
        F.text('ctaLink', 'Button link'),
        F.select('sticky', 'Sticky on scroll', [['yes', 'Yes'], ['no', 'No']]),
      ],
      defaults: { brand: 'My Site', ctaText: '', ctaLink: '/contact', sticky: 'yes' },
      render(p, ctx) {
        const pages = ctx.site.pages.filter((pg) => !pg.hideInNav);
        const links = pages
          .map((pg) => {
            const href = link('/' + pg.slug, ctx);
            const cur = pg.slug === ctx.page.slug ? ' aria-current="page"' : '';
            return '<a href="' + esc(href) + '"' + cur + '>' + esc(pg.title) + '</a>';
          })
          .join('');
        const logo = safeUrl(p.logo) ? '<img src="' + esc(safeUrl(p.logo)) + '" alt="">' : '';
        const id = 'nav' + ctx.index;
        return (
          '<header class="nav' + (p.sticky === 'no' ? '' : ' sticky') + '"><div class="wrap nav-in">' +
          '<a class="brand" href="' + esc(link('/', ctx)) + '">' + logo + '<span>' + esc(p.brand) + '</span></a>' +
          '<input type="checkbox" id="' + id + '" class="nav-t" aria-label="Menu"><label for="' + id + '" class="nav-b">☰</label>' +
          '<nav class="nav-l">' + links + btn(p.ctaText, p.ctaLink, ctx, 'sm') + '</nav>' +
          '</div></header>'
        );
      },
    },

    hero: {
      label: 'Hero',
      icon: '★',
      fields: [
        F.text('eyebrow', 'Small label above heading'),
        F.text('heading', 'Heading'),
        F.area('subheading', 'Subheading'),
        F.text('buttonText', 'Primary button text'),
        F.text('buttonLink', 'Primary button link'),
        F.text('button2Text', 'Secondary button text'),
        F.text('button2Link', 'Secondary button link'),
        F.image('image', 'Image'),
        F.select('layout', 'Layout', [['centered', 'Centered'], ['split', 'Text + image'], ['background', 'Image background']]),
        BG,
      ],
      defaults: {
        heading: 'Build something people love',
        subheading: 'A short sentence that explains what you do and why it matters.',
        buttonText: 'Get started', buttonLink: '/contact', layout: 'centered', bg: 'default',
      },
      render(p, ctx) {
        const text =
          '<div class="hero-text">' +
          (p.eyebrow ? '<div class="eyebrow">' + esc(p.eyebrow) + '</div>' : '') +
          '<h1>' + inline(p.heading, ctx) + '</h1>' +
          (p.subheading ? '<p class="lead">' + inline(p.subheading, ctx) + '</p>' : '') +
          '<div class="btns">' + btn(p.buttonText, p.buttonLink, ctx) + btn(p.button2Text, p.button2Link, ctx, 'ghost') + '</div>' +
          '</div>';
        if (p.layout === 'split') {
          return section(p, '<div class="hero split">' + text + '<div class="hero-img">' + img(p.image, '', 'cover') + '</div></div>', 'hero-sec');
        }
        if (p.layout === 'background') {
          const u = safeUrl(p.image);
          const style = u ? ' style="background-image:linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.55)),url(&quot;' + esc(u) + '&quot;)"' : '';
          return '<section class="sec hero-sec hero-bgimg"' + style + '><div class="wrap"><div class="hero centered">' + text + '</div></div></section>';
        }
        return section(p, '<div class="hero centered">' + text + (safeUrl(p.image) ? '<div class="hero-img wide">' + img(p.image, '', 'cover') + '</div>' : '') + '</div>', 'hero-sec');
      },
    },

    text: {
      label: 'Text',
      icon: '¶',
      fields: [F.text('heading', 'Heading'), F.area('body', 'Text (**bold**, *italic*, [link](url))'), F.select('align', 'Alignment', [['left', 'Left'], ['center', 'Center']]), BG],
      defaults: { heading: 'About us', body: 'Tell your story here. Use a blank line to start a new paragraph.', align: 'left', bg: 'default' },
      render(p, ctx) {
        return section(p, '<div class="prose align-' + esc(p.align || 'left') + '">' + (p.heading ? '<h2>' + inline(p.heading, ctx) + '</h2>' : '') + rich(p.body, ctx) + '</div>');
      },
    },

    imageText: {
      label: 'Image + text',
      icon: '◧',
      fields: [F.image('image'), F.text('heading', 'Heading'), F.area('body', 'Text'), F.text('buttonText', 'Button text'), F.text('buttonLink', 'Button link'), F.select('side', 'Image side', [['left', 'Left'], ['right', 'Right']]), BG],
      defaults: { heading: 'Our approach', body: 'Describe how you work and what makes you different.', side: 'left', bg: 'default' },
      render(p, ctx) {
        return section(p,
          '<div class="split-2 img-' + esc(p.side || 'left') + '"><div class="split-img">' + img(p.image, p.heading, 'cover') + '</div>' +
          '<div class="prose">' + (p.heading ? '<h2>' + inline(p.heading, ctx) + '</h2>' : '') + rich(p.body, ctx) +
          (p.buttonText ? '<div class="btns">' + btn(p.buttonText, p.buttonLink, ctx) + '</div>' : '') + '</div></div>');
      },
    },

    features: {
      label: 'Features / services',
      icon: '▦',
      fields: [
        F.text('heading', 'Heading'), F.area('subheading', 'Subheading'), COLS,
        F.items('items', 'Items', [F.text('icon', 'Icon (emoji)'), F.text('title', 'Title'), F.area('text', 'Text')], { icon: '✨', title: 'New feature', text: 'Describe it.' }),
        BG,
      ],
      defaults: {
        heading: 'What we offer', columns: '3', bg: 'alt',
        items: [
          { icon: '⚡', title: 'Fast', text: 'Explain the benefit in one or two lines.' },
          { icon: '🔒', title: 'Secure', text: 'Explain the benefit in one or two lines.' },
          { icon: '💬', title: 'Supported', text: 'Explain the benefit in one or two lines.' },
        ],
      },
      render(p, ctx) {
        const items = list(p.items).map((it) =>
          '<div class="card">' + (it.icon ? '<div class="icon">' + esc(it.icon) + '</div>' : '') +
          '<h3>' + esc(it.title) + '</h3><p>' + inline(it.text, ctx) + '</p></div>').join('');
        return section(p, heading(p, ctx) + '<div class="grid c' + esc(p.columns || '3') + '">' + items + '</div>');
      },
    },

    stats: {
      label: 'Stats / numbers',
      icon: '#',
      fields: [F.items('items', 'Stats', [F.text('value', 'Value'), F.text('label', 'Label')], { value: '100+', label: 'Label' }), BG],
      defaults: { bg: 'primary', items: [{ value: '10k+', label: 'Customers' }, { value: '99.9%', label: 'Uptime' }, { value: '24/7', label: 'Support' }, { value: '4.9★', label: 'Rating' }] },
      render(p) {
        return section(p, '<div class="stats">' + list(p.items).map((it) => '<div><strong>' + esc(it.value) + '</strong><span>' + esc(it.label) + '</span></div>').join('') + '</div>');
      },
    },

    image: {
      label: 'Image',
      icon: '▣',
      fields: [F.image('src'), F.text('alt', 'Alt text (accessibility)'), F.text('caption', 'Caption'), F.select('width', 'Width', [['normal', 'Normal'], ['wide', 'Wide'], ['full', 'Full width']]), BG],
      defaults: { width: 'wide', bg: 'default' },
      render(p, ctx) {
        const fig = '<figure class="fig w-' + esc(p.width || 'wide') + '">' + img(p.src, p.alt) + (p.caption ? '<figcaption>' + inline(p.caption, ctx) + '</figcaption>' : '') + '</figure>';
        if (p.width === 'full') return '<section class="sec flush bg-' + esc(p.bg || 'default') + '">' + fig + '</section>';
        return section(p, fig);
      },
    },

    gallery: {
      label: 'Gallery',
      icon: '▤',
      fields: [F.text('heading', 'Heading'), F.area('subheading', 'Subheading'), COLS, F.items('items', 'Images', [F.image('src'), F.text('caption', 'Caption')], { src: '', caption: '' }), BG],
      defaults: { heading: 'Gallery', columns: '3', bg: 'default', items: [{}, {}, {}, {}, {}, {}] },
      render(p, ctx) {
        const items = list(p.items).map((it) => '<figure class="g-item">' + img(it.src, it.caption, 'cover') + (it.caption ? '<figcaption>' + esc(it.caption) + '</figcaption>' : '') + '</figure>').join('');
        return section(p, heading(p, ctx) + '<div class="grid gallery c' + esc(p.columns || '3') + '">' + items + '</div>');
      },
    },

    testimonials: {
      label: 'Testimonials',
      icon: '❝',
      fields: [F.text('heading', 'Heading'), F.items('items', 'Testimonials', [F.area('quote', 'Quote'), F.text('name', 'Name'), F.text('role', 'Role / company'), F.image('avatar', 'Photo')], { quote: 'Great experience!', name: 'Customer', role: '' }), BG],
      defaults: { heading: 'What people say', bg: 'alt', items: [{ quote: 'Working with them was a fantastic experience. Highly recommended.', name: 'Alex Morgan', role: 'Founder, Acme' }, { quote: 'Professional, fast and friendly. We will be back.', name: 'Sam Lee', role: 'Marketing Lead' }] },
      render(p, ctx) {
        const items = list(p.items).map((it) =>
          '<figure class="card quote"><blockquote>“' + inline(it.quote, ctx) + '”</blockquote><figcaption>' +
          (safeUrl(it.avatar) ? img(it.avatar, it.name, 'avatar') : '') +
          '<div><strong>' + esc(it.name) + '</strong>' + (it.role ? '<span>' + esc(it.role) + '</span>' : '') + '</div></figcaption></figure>').join('');
        return section(p, heading(p, ctx) + '<div class="grid c' + (list(p.items).length >= 3 ? '3' : '2') + '">' + items + '</div>');
      },
    },

    pricing: {
      label: 'Pricing',
      icon: '$',
      fields: [
        F.text('heading', 'Heading'), F.area('subheading', 'Subheading'),
        F.items('items', 'Plans', [
          F.text('name', 'Plan name'), F.text('price', 'Price'), F.text('period', 'Period (e.g. /month)'),
          F.area('features', 'Features (one per line)'), F.text('buttonText', 'Button text'), F.text('buttonLink', 'Button link'),
          F.select('featured', 'Highlight', [['no', 'No'], ['yes', 'Yes']]),
        ], { name: 'Plan', price: '$0', period: '/mo', features: 'Feature', buttonText: 'Choose', buttonLink: '/contact', featured: 'no' }),
        BG,
      ],
      defaults: {
        heading: 'Simple pricing', bg: 'default',
        items: [
          { name: 'Starter', price: '$9', period: '/mo', features: '1 project\nEmail support', buttonText: 'Choose', buttonLink: '/contact', featured: 'no' },
          { name: 'Pro', price: '$29', period: '/mo', features: '10 projects\nPriority support\nAnalytics', buttonText: 'Choose', buttonLink: '/contact', featured: 'yes' },
          { name: 'Team', price: '$99', period: '/mo', features: 'Unlimited projects\nDedicated manager', buttonText: 'Contact us', buttonLink: '/contact', featured: 'no' },
        ],
      },
      render(p, ctx) {
        const items = list(p.items).map((it) =>
          '<div class="card plan' + (it.featured === 'yes' ? ' featured' : '') + '"><h3>' + esc(it.name) + '</h3>' +
          '<div class="price">' + esc(it.price) + '<small>' + esc(it.period) + '</small></div>' +
          '<ul>' + lines(it.features).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' +
          btn(it.buttonText, it.buttonLink, ctx, it.featured === 'yes' ? '' : 'ghost') + '</div>').join('');
        return section(p, heading(p, ctx) + '<div class="grid c' + Math.min(4, Math.max(1, list(p.items).length)) + '">' + items + '</div>');
      },
    },

    menu: {
      label: 'Menu / price list',
      icon: '☕',
      fields: [F.text('heading', 'Heading'), F.area('subheading', 'Subheading'), F.items('items', 'Items', [F.text('name', 'Name'), F.text('description', 'Description'), F.text('price', 'Price')], { name: 'Item', description: '', price: '$10' }), BG],
      defaults: { heading: 'Menu', bg: 'default', items: [{ name: 'Item one', description: 'Short description', price: '$12' }, { name: 'Item two', description: 'Short description', price: '$14' }] },
      render(p, ctx) {
        const items = list(p.items).map((it) => '<div class="m-item"><div class="m-row"><strong>' + esc(it.name) + '</strong><span class="m-dots"></span><span class="m-price">' + esc(it.price) + '</span></div>' + (it.description ? '<p>' + esc(it.description) + '</p>' : '') + '</div>').join('');
        return section(p, heading(p, ctx) + '<div class="menu">' + items + '</div>');
      },
    },

    team: {
      label: 'Team',
      icon: '☺',
      fields: [F.text('heading', 'Heading'), F.area('subheading', 'Subheading'), COLS, F.items('items', 'People', [F.image('photo', 'Photo'), F.text('name', 'Name'), F.text('role', 'Role'), F.area('bio', 'Short bio')], { name: 'Name', role: 'Role' }), BG],
      defaults: { heading: 'Meet the team', columns: '3', bg: 'default', items: [{ name: 'Jordan Smith', role: 'CEO' }, { name: 'Riley Chen', role: 'Designer' }, { name: 'Casey Park', role: 'Engineer' }] },
      render(p, ctx) {
        const items = list(p.items).map((it) => '<div class="person">' + img(it.photo, it.name, 'cover') + '<h3>' + esc(it.name) + '</h3><span>' + esc(it.role) + '</span>' + (it.bio ? '<p>' + inline(it.bio, ctx) + '</p>' : '') + '</div>').join('');
        return section(p, heading(p, ctx) + '<div class="grid c' + esc(p.columns || '3') + '">' + items + '</div>');
      },
    },

    faq: {
      label: 'FAQ',
      icon: '?',
      fields: [F.text('heading', 'Heading'), F.items('items', 'Questions', [F.text('q', 'Question'), F.area('a', 'Answer')], { q: 'Question?', a: 'Answer.' }), BG],
      defaults: { heading: 'Frequently asked questions', bg: 'default', items: [{ q: 'How does it work?', a: 'Explain it simply.' }, { q: 'How much does it cost?', a: 'See our pricing.' }] },
      render(p, ctx) {
        return section(p, heading(p, ctx) + '<div class="faq">' + list(p.items).map((it) => '<details><summary>' + esc(it.q) + '</summary><div>' + rich(it.a, ctx) + '</div></details>').join('') + '</div>');
      },
    },

    video: {
      label: 'Video (YouTube/Vimeo)',
      icon: '▶',
      fields: [F.text('heading', 'Heading'), F.text('url', 'YouTube or Vimeo URL'), BG],
      defaults: { heading: '', url: '', bg: 'default' },
      render(p, ctx) {
        let src = '';
        const u = String(p.url || '');
        let m = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
        if (m) src = 'https://www.youtube-nocookie.com/embed/' + m[1];
        else if ((m = u.match(/vimeo\.com\/(\d+)/))) src = 'https://player.vimeo.com/video/' + m[1];
        const frame = src
          ? '<div class="video"><iframe src="' + esc(src) + '" title="Video" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>'
          : '<div class="video ph"></div>';
        return section(p, heading(p, ctx) + frame);
      },
    },

    cta: {
      label: 'Call to action',
      icon: '➜',
      fields: [F.text('heading', 'Heading'), F.area('text', 'Text'), F.text('buttonText', 'Button text'), F.text('buttonLink', 'Button link'), BG],
      defaults: { heading: 'Ready to get started?', text: 'Join hundreds of happy customers today.', buttonText: 'Contact us', buttonLink: '/contact', bg: 'primary' },
      render(p, ctx) {
        return section(p, '<div class="cta"><h2>' + inline(p.heading, ctx) + '</h2>' + (p.text ? '<p>' + inline(p.text, ctx) + '</p>' : '') + '<div class="btns">' + btn(p.buttonText, p.buttonLink, ctx, p.bg === 'primary' ? 'light' : '') + '</div></div>');
      },
    },

    contact: {
      label: 'Contact',
      icon: '✉',
      fields: [
        F.text('heading', 'Heading'), F.area('text', 'Text'), F.text('email', 'Email'), F.text('phone', 'Phone'), F.area('address', 'Address'),
        F.area('hours', 'Opening hours'),
        F.select('showForm', 'Show contact form', [['yes', 'Yes'], ['no', 'No']]), F.text('formButton', 'Form button text'),
        BG,
      ],
      defaults: { heading: 'Get in touch', text: "We'd love to hear from you.", email: 'hello@example.com', phone: '', address: '', showForm: 'yes', formButton: 'Send message', bg: 'default' },
      render(p, ctx) {
        const info =
          '<div class="prose"><h2>' + inline(p.heading, ctx) + '</h2>' + rich(p.text, ctx) + '<ul class="contact-list">' +
          (p.email ? '<li><span>Email</span><a href="mailto:' + esc(p.email) + '">' + esc(p.email) + '</a></li>' : '') +
          (p.phone ? '<li><span>Phone</span><a href="tel:' + esc(String(p.phone).replace(/[^\d+]/g, '')) + '">' + esc(p.phone) + '</a></li>' : '') +
          (p.address ? '<li><span>Address</span><div>' + inline(p.address, ctx) + '</div></li>' : '') +
          (p.hours ? '<li><span>Hours</span><div>' + inline(p.hours, ctx) + '</div></li>' : '') +
          '</ul></div>';
        let form = '';
        if (p.showForm !== 'no') {
          const live = ctx.mode === 'live';
          form =
            '<form class="card form" method="post" action="' + (live ? esc(ctx.base + '__form') : '#') + '"' + (live ? '' : ' onsubmit="return false"') + '>' +
            '<input type="hidden" name="page" value="' + esc(ctx.page.slug) + '">' +
            '<input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">' +
            '<label>Name<input name="name" required maxlength="200"></label>' +
            '<label>Email<input name="email" type="email" required maxlength="200"></label>' +
            '<label>Message<textarea name="message" rows="5" required maxlength="5000"></textarea></label>' +
            '<button class="btn" type="submit">' + esc(p.formButton || 'Send') + '</button></form>';
        }
        return section(p, '<div class="split-2 contact">' + info + form + '</div>');
      },
    },

    spacer: {
      label: 'Spacer / divider',
      icon: '—',
      fields: [F.select('size', 'Size', [['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]), F.select('line', 'Show line', [['no', 'No'], ['yes', 'Yes']])],
      defaults: { size: 'md', line: 'no' },
      render(p) {
        return '<div class="spacer s-' + esc(p.size || 'md') + '">' + (p.line === 'yes' ? '<div class="wrap"><hr></div>' : '') + '</div>';
      },
    },

    footer: {
      label: 'Footer',
      icon: '▁',
      fields: [F.text('brand', 'Brand name'), F.area('text', 'Text'), F.items('links', 'Links', [F.text('label', 'Label'), F.text('url', 'URL')], { label: 'Link', url: '/' }), F.text('copyright', 'Copyright line')],
      defaults: { brand: 'My Site', text: '', links: [], copyright: '© ' + new Date().getFullYear() + ' My Site. All rights reserved.' },
      render(p, ctx) {
        const links = list(p.links).map((l) => '<a href="' + esc(link(l.url, ctx)) + '">' + esc(l.label) + '</a>').join('');
        return '<footer class="foot"><div class="wrap"><div class="foot-top"><div><strong class="brand">' + esc(p.brand) + '</strong>' + (p.text ? '<p>' + inline(p.text, ctx) + '</p>' : '') + '</div><nav>' + links + '</nav></div>' +
          (p.copyright ? '<div class="foot-bottom">' + esc(p.copyright) + '</div>' : '') + '</div></footer>';
      },
    },
  };

  // ---------- theme ----------
  const FONTS = {
    system: { label: 'System UI', stack: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" },
    Inter: { label: 'Inter', stack: "'Inter',system-ui,sans-serif", google: 'Inter:wght@400;600;700;800' },
    Poppins: { label: 'Poppins', stack: "'Poppins',system-ui,sans-serif", google: 'Poppins:wght@400;600;700' },
    Montserrat: { label: 'Montserrat', stack: "'Montserrat',system-ui,sans-serif", google: 'Montserrat:wght@400;600;700;800' },
    'DM Sans': { label: 'DM Sans', stack: "'DM Sans',system-ui,sans-serif", google: 'DM+Sans:wght@400;600;700' },
    'Space Grotesk': { label: 'Space Grotesk', stack: "'Space Grotesk',system-ui,sans-serif", google: 'Space+Grotesk:wght@400;600;700' },
    'Playfair Display': { label: 'Playfair Display (serif)', stack: "'Playfair Display',Georgia,serif", google: 'Playfair+Display:wght@400;600;700' },
    Lora: { label: 'Lora (serif)', stack: "'Lora',Georgia,serif", google: 'Lora:wght@400;600;700' },
    Merriweather: { label: 'Merriweather (serif)', stack: "'Merriweather',Georgia,serif", google: 'Merriweather:wght@400;700' },
  };

  const DEFAULT_THEME = {
    primary: '#4f46e5', background: '#ffffff', surface: '#f5f5f7', text: '#1d1d1f', muted: '#6e6e73',
    headingFont: 'Inter', bodyFont: 'Inter', radius: '12', customCss: '',
  };

  const color = (c, fb) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : fb);

  function themeCss(t) {
    t = Object.assign({}, DEFAULT_THEME, t || {});
    const hf = (FONTS[t.headingFont] || FONTS.system).stack;
    const bf = (FONTS[t.bodyFont] || FONTS.system).stack;
    const r = Math.max(0, Math.min(40, parseInt(t.radius, 10) || 0));
    return ':root{--p:' + color(t.primary, DEFAULT_THEME.primary) + ';--bg:' + color(t.background, '#fff') + ';--sf:' + color(t.surface, '#f5f5f7') +
      ';--tx:' + color(t.text, '#111') + ';--mu:' + color(t.muted, '#666') + ';--hf:' + hf + ';--bf:' + bf + ';--r:' + r + 'px}';
  }

  function fontLinks(t) {
    t = Object.assign({}, DEFAULT_THEME, t || {});
    const fams = [t.headingFont, t.bodyFont].filter((f, i, a) => FONTS[f] && FONTS[f].google && a.indexOf(f) === i).map((f) => 'family=' + FONTS[f].google);
    if (!fams.length) return '';
    return '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?' + fams.join('&') + '&display=swap">';
  }

  const BASE_CSS = `
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--tx);font-family:var(--bf);font-size:17px;line-height:1.6;-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:var(--hf);line-height:1.15;margin:0 0 .5em;letter-spacing:-.01em}h1{font-size:clamp(2.2rem,5vw,3.6rem)}h2{font-size:clamp(1.7rem,3.2vw,2.4rem)}h3{font-size:1.2rem}
p{margin:0 0 1em}a{color:var(--p)}img{max-width:100%;display:block}
.wrap{max-width:1140px;margin:0 auto;padding:0 24px}
.sec{padding:88px 0}.sec.flush{padding:0}
.bg-alt{background:var(--sf)}.bg-primary{background:var(--p);color:#fff}.bg-dark{background:#111214;color:#f2f2f2}
.bg-primary a:not(.btn),.bg-dark a:not(.btn){color:inherit}
.bg-primary .sec-sub,.bg-dark .sec-sub,.bg-primary .lead,.bg-dark .lead{color:inherit;opacity:.85}
.bg-dark .card,.bg-primary .card{background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.15);color:inherit}
.sec-head{text-align:center;max-width:720px;margin:0 auto 48px}.sec-sub{color:var(--mu);font-size:1.1rem}
.btn{display:inline-block;background:var(--p);color:#fff;text-decoration:none;padding:13px 26px;border-radius:var(--r);font-weight:600;border:2px solid var(--p);transition:transform .15s,opacity .15s;cursor:pointer;font:inherit;font-weight:600}
.btn:hover{transform:translateY(-1px);opacity:.92}.btn.ghost{background:transparent;color:var(--p)}.btn.sm{padding:8px 18px;font-size:.95rem}
.btn.light{background:#fff;color:var(--p);border-color:#fff}
.bg-primary .btn:not(.light){background:#fff;color:var(--p);border-color:#fff}.bg-primary .btn.ghost,.bg-dark .btn.ghost,.hero-bgimg .btn.ghost{background:transparent;color:#fff;border-color:rgba(255,255,255,.7)}
.btns{display:flex;gap:12px;flex-wrap:wrap;margin-top:28px}
.nav{background:var(--bg);border-bottom:1px solid rgba(127,127,127,.15);z-index:50}.nav.sticky{position:sticky;top:0;backdrop-filter:saturate(180%) blur(10px);background:color-mix(in srgb,var(--bg) 88%,transparent)}
.nav-in{display:flex;align-items:center;justify-content:space-between;height:68px}
.brand{display:flex;align-items:center;gap:10px;font-family:var(--hf);font-weight:700;font-size:1.25rem;color:var(--tx);text-decoration:none}.brand img{height:34px;width:auto}
.nav-l{display:flex;align-items:center;gap:26px}.nav-l a:not(.btn){color:var(--tx);text-decoration:none;font-weight:500;opacity:.8}.nav-l a:not(.btn):hover,.nav-l a[aria-current]{opacity:1;color:var(--p)}
.nav-t,.nav-b{display:none}
@media(max-width:760px){.nav-b{display:block;font-size:1.5rem;cursor:pointer;padding:6px}.nav-l{display:none;position:absolute;left:0;right:0;top:68px;background:var(--bg);flex-direction:column;align-items:flex-start;padding:16px 24px 24px;border-bottom:1px solid rgba(127,127,127,.2)}.nav-t:checked~.nav-l{display:flex}.nav-in{position:relative}}
.hero-sec{padding:110px 0}.hero.centered{text-align:center;max-width:820px;margin:0 auto}.hero.centered .btns{justify-content:center}
.hero .lead{font-size:1.25rem;color:var(--mu);max-width:640px}.hero.centered .lead{margin-left:auto;margin-right:auto}
.eyebrow{display:inline-block;font-size:.85rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--p);margin-bottom:14px}
.bg-primary .eyebrow,.hero-bgimg .eyebrow{color:inherit;opacity:.85}
.hero.split{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:center}
.hero-img{border-radius:calc(var(--r)*1.5);overflow:hidden;aspect-ratio:4/3}.hero-img.wide{margin-top:56px;aspect-ratio:16/8}
.hero-bgimg{background:#222 center/cover no-repeat;color:#fff;padding:160px 0}.hero-bgimg .lead{color:rgba(255,255,255,.88)}
.cover{width:100%;height:100%;object-fit:cover}
.ph{background:linear-gradient(135deg,color-mix(in srgb,var(--p) 30%,#fff),color-mix(in srgb,var(--p) 70%,#000));width:100%;height:100%;min-height:200px}
.prose{max-width:760px}.prose.align-center{text-align:center;margin:0 auto}.sec>.wrap>.prose.align-left{margin:0 auto}
.split-2{display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:center}.split-2 .prose{max-width:none}
.split-img{border-radius:calc(var(--r)*1.5);overflow:hidden;aspect-ratio:4/3}.split-2.img-right .split-img{order:2}
.grid{display:grid;gap:24px}.grid.c2{grid-template-columns:repeat(2,1fr)}.grid.c3{grid-template-columns:repeat(3,1fr)}.grid.c4{grid-template-columns:repeat(4,1fr)}.grid.c1{grid-template-columns:minmax(0,420px);justify-content:center}
.card{background:var(--bg);border:1px solid rgba(127,127,127,.18);border-radius:var(--r);padding:28px}.bg-alt .card{background:var(--bg)}
.card p{color:var(--mu);margin:0}.bg-primary .card p,.bg-dark .card p{color:inherit;opacity:.8}
.icon{font-size:2rem;margin-bottom:12px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:24px;text-align:center}.stats strong{display:block;font-family:var(--hf);font-size:2.6rem;line-height:1.1}.stats span{opacity:.8}
.fig{margin:0 auto}.fig.w-normal{max-width:760px}.fig img,.fig .ph{border-radius:var(--r);width:100%}.fig.w-full img{border-radius:0;max-height:640px;object-fit:cover}.fig figcaption{text-align:center;color:var(--mu);margin-top:12px;font-size:.95rem}
.gallery .g-item{margin:0;border-radius:var(--r);overflow:hidden;aspect-ratio:1;position:relative}.gallery figcaption{position:absolute;left:0;right:0;bottom:0;padding:10px 14px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.6));font-size:.9rem}
.quote{margin:0;display:flex;flex-direction:column;justify-content:space-between}.quote blockquote{margin:0 0 20px;font-size:1.1rem}.quote figcaption{display:flex;align-items:center;gap:12px}.quote figcaption span{display:block;color:var(--mu);font-size:.9rem}
.avatar{width:46px;height:46px;border-radius:50%;object-fit:cover}
.plan{display:flex;flex-direction:column}.plan.featured{border:2px solid var(--p);box-shadow:0 20px 40px -20px color-mix(in srgb,var(--p) 60%,transparent)}.price{font-family:var(--hf);font-size:2.6rem;font-weight:700;margin:8px 0 16px}.price small{font-size:1rem;color:var(--mu);font-weight:400}
.plan ul{list-style:none;padding:0;margin:0 0 24px;flex:1}.plan li{padding:6px 0;border-bottom:1px solid rgba(127,127,127,.12)}.plan li:before{content:'✓ ';color:var(--p);font-weight:700}
.menu{max-width:760px;margin:0 auto}.m-item{padding:14px 0}.m-row{display:flex;align-items:baseline;gap:10px}.m-dots{flex:1;border-bottom:2px dotted rgba(127,127,127,.4)}.m-price{font-weight:700;color:var(--p)}.m-item p{color:var(--mu);margin:4px 0 0;font-size:.95rem}
.person{text-align:center}.person img,.person .ph{width:160px;height:160px;border-radius:50%;margin:0 auto 16px;min-height:0}.person h3{margin-bottom:4px}.person span{color:var(--mu)}.person p{margin-top:10px;color:var(--mu);font-size:.95rem}
.faq{max-width:760px;margin:0 auto}.faq details{border-bottom:1px solid rgba(127,127,127,.2);padding:18px 0}.faq summary{cursor:pointer;font-weight:600;font-size:1.1rem}.faq details div{padding-top:10px;color:var(--mu)}
.video{position:relative;aspect-ratio:16/9;border-radius:var(--r);overflow:hidden;max-width:900px;margin:0 auto}.video iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.cta{text-align:center;max-width:720px;margin:0 auto}.cta .btns{justify-content:center}
.contact{align-items:start}.contact-list{list-style:none;padding:0;margin:24px 0 0}.contact-list li{padding:10px 0;border-top:1px solid rgba(127,127,127,.15)}.contact-list span{display:block;font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;color:var(--mu)}
.form label{display:block;font-weight:600;font-size:.92rem;margin-bottom:14px}.form input,.form textarea{display:block;width:100%;margin-top:6px;padding:12px 14px;border:1px solid rgba(127,127,127,.35);border-radius:calc(var(--r)*.6);font:inherit;background:var(--bg);color:var(--tx)}
.hp{position:absolute;left:-9999px}
.spacer.s-sm{padding:16px 0}.spacer.s-md{padding:40px 0}.spacer.s-lg{padding:80px 0}.spacer hr{border:0;border-top:1px solid rgba(127,127,127,.25);margin:0}
.foot{background:var(--sf);padding:56px 0 28px;font-size:.95rem}.foot-top{display:flex;justify-content:space-between;gap:32px;flex-wrap:wrap}.foot p{color:var(--mu);max-width:420px;margin-top:8px}
.foot nav{display:flex;gap:22px;flex-wrap:wrap}.foot nav a{color:var(--tx);text-decoration:none;opacity:.75}.foot nav a:hover{opacity:1}.foot-bottom{margin-top:40px;padding-top:20px;border-top:1px solid rgba(127,127,127,.2);color:var(--mu);font-size:.88rem}
.wsb-badge{position:fixed;right:16px;bottom:16px;z-index:90;background:#111;color:#fff!important;font:600 12px/1 system-ui,sans-serif;padding:9px 13px;border-radius:999px;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.25);opacity:.92}.wsb-badge:hover{opacity:1}
.notice{background:#ecfdf5;color:#065f46;padding:14px 20px;text-align:center;font-weight:600}
@media(max-width:900px){.grid.c3,.grid.c4{grid-template-columns:repeat(2,1fr)}.hero.split,.split-2{grid-template-columns:1fr;gap:36px}.split-2.img-right .split-img{order:0}}
@media(max-width:600px){.grid.c2,.grid.c3,.grid.c4{grid-template-columns:1fr}.gallery.grid{grid-template-columns:repeat(2,1fr)}.sec{padding:64px 0}.hero-sec{padding:72px 0}.hero-bgimg{padding:110px 0}}
`;

  // Injected only into the editor's preview iframe: click-to-select + highlight.
  const EDIT_CSS = '.wsb-b{position:relative}.wsb-b:hover{outline:2px dashed rgba(79,70,229,.5);outline-offset:-2px;cursor:pointer}.wsb-b.sel{outline:2px solid #4f46e5;outline-offset:-2px}.wsb-b.sel:before{content:attr(data-label);position:absolute;top:0;left:0;z-index:60;background:#4f46e5;color:#fff;font:600 11px/1 system-ui;padding:5px 8px;border-bottom-right-radius:6px}.wsb-empty{padding:120px 24px;text-align:center;color:#888;font:16px system-ui}';
  const EDIT_JS =
    "document.addEventListener('click',function(e){var a=e.target.closest('a');if(a){e.preventDefault();var h=a.getAttribute('href')||'';if(h[0]==='/'&&h[1]!=='/'){parent.postMessage({wsb:'navigate',slug:h.slice(1).split(/[?#]/)[0]},'*');return}}" +
    "var b=e.target.closest('.wsb-b');if(b){parent.postMessage({wsb:'select',index:+b.dataset.i},'*')}},true);" +
    "document.addEventListener('submit',function(e){e.preventDefault()},true);";

  function findPage(site, slug) {
    const pages = list(site.pages);
    slug = String(slug || '').replace(/^\/+|\/+$/g, '');
    return pages.find((p) => p.slug === slug) || null;
  }

  /**
   * opts.mode: 'live' (published), 'preview' (read-only preview), 'edit' (editor iframe)
   * opts.base: path prefix for internal links (default '/')
   * opts.selected: index of selected block (edit mode)
   * opts.notice: optional banner text
   */
  function renderPage(site, slug, opts) {
    opts = opts || {};
    site = site || {};
    site.pages = list(site.pages);
    const page = findPage(site, slug) || site.pages[0] || { slug: '', title: 'Home', blocks: [] };
    const ctx = { site, page, mode: opts.mode || 'live', base: opts.base || '/', index: 0 };
    const theme = Object.assign({}, DEFAULT_THEME, site.theme || {});
    const seo = site.seo || {};
    const blocks = list(page.blocks);

    let body = blocks.map((b, i) => {
      const def = BLOCKS[b.type];
      if (!def) return '';
      ctx.index = i;
      let html;
      try { html = def.render(Object.assign({}, b.props || {}), ctx); }
      catch (e) { html = '<!-- block error -->'; }
      if (ctx.mode === 'edit') {
        return '<div class="wsb-b' + (opts.selected === i ? ' sel' : '') + '" data-i="' + i + '" data-label="' + esc(def.label) + '">' + html + '</div>';
      }
      return html;
    }).join('\n');

    if (!blocks.length && ctx.mode === 'edit') body = '<div class="wsb-empty">This page is empty — add a block from the left panel.</div>';
    if (opts.notice) body = '<div class="notice">' + esc(opts.notice) + '</div>' + body;
    if (opts.badge) body += '<a class="wsb-badge" href="' + esc(safeUrl(opts.badge.href)) + '" target="_blank" rel="noopener">⚡ ' + esc(opts.badge.text) + '</a>';

    const siteTitle = seo.title || 'My Site';
    const title = page.slug ? page.title + ' | ' + siteTitle : siteTitle;
    const custom = String(theme.customCss || '').replace(/</g, '');

    return '<!DOCTYPE html><html lang="' + esc(seo.lang || 'en') + '"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(title) + '</title>' +
      (seo.description ? '<meta name="description" content="' + esc(seo.description) + '">' : '') +
      '<meta property="og:title" content="' + esc(title) + '">' +
      (seo.description ? '<meta property="og:description" content="' + esc(seo.description) + '">' : '') +
      (safeUrl(seo.favicon) ? '<link rel="icon" href="' + esc(safeUrl(seo.favicon)) + '">' : '') +
      fontLinks(theme) +
      '<style>' + themeCss(theme) + BASE_CSS + (ctx.mode === 'edit' ? EDIT_CSS : '') + custom + '</style>' +
      '</head><body>' + body +
      (ctx.mode === 'edit' ? '<script>' + EDIT_JS + '</script>' : '') +
      '</body></html>';
  }

  let _id = 0;
  function uid() {
    return Date.now().toString(36) + (++_id).toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function newBlock(type) {
    const def = BLOCKS[type];
    return { id: uid(), type, props: JSON.parse(JSON.stringify(def.defaults || {})) };
  }

  return { BLOCKS, FONTS, DEFAULT_THEME, renderPage, findPage, newBlock, uid, esc, safeUrl };
});
