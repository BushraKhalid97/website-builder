// Built-in starter templates. Seeded into the DB on startup (missing ones only).
const { uid } = require('./renderer');

const img = (id, w = 1400) => `https://images.unsplash.com/${id}?w=${w}&q=80&auto=format&fit=crop`;
const b = (type, props) => ({ id: uid(), type, props });
const page = (slug, title, blocks) => ({ id: uid(), slug, title, blocks });
const year = new Date().getFullYear();

function nav(brand, ctaText, ctaLink = '/contact') {
  return b('navbar', { brand, ctaText, ctaLink, sticky: 'yes' });
}
function foot(brand, text, links = []) {
  return b('footer', { brand, text, links, copyright: `© ${year} ${brand}. All rights reserved.` });
}

const TEMPLATES = [
  {
    key: 'business',
    name: 'Business Pro',
    category: 'Business',
    description: 'Clean multi-page site for agencies, consultants and small businesses.',
    data: {
      seo: { title: 'Northwind Consulting', description: 'Strategy and growth consulting for modern teams.' },
      theme: { primary: '#2563eb', background: '#ffffff', surface: '#f4f6fb', text: '#0f172a', muted: '#64748b', headingFont: 'Inter', bodyFont: 'Inter', radius: '12' },
      pages: [
        page('', 'Home', [
          nav('Northwind', 'Book a call'),
          b('hero', { eyebrow: 'Strategy · Growth · Operations', heading: 'We help ambitious teams grow faster', subheading: 'Practical consulting that turns plans into measurable results — without the jargon.', buttonText: 'Book a free call', buttonLink: '/contact', button2Text: 'Our services', button2Link: '/services', image: img('photo-1522071820081-009f0129c71c'), layout: 'split', bg: 'default' }),
          b('stats', { bg: 'primary', items: [{ value: '250+', label: 'Clients served' }, { value: '12 yrs', label: 'Experience' }, { value: '3.4×', label: 'Average ROI' }, { value: '98%', label: 'Would recommend' }] }),
          b('features', { heading: 'How we help', subheading: 'Focused services that move the needle.', columns: '3', bg: 'default', items: [{ icon: '📈', title: 'Growth strategy', text: 'Find the channels and markets that will actually scale.' }, { icon: '⚙️', title: 'Operations', text: 'Streamline processes so your team can do its best work.' }, { icon: '🧭', title: 'Leadership coaching', text: 'Support for founders and managers through every stage.' }] }),
          b('imageText', { image: img('photo-1497366216548-37526070297c'), heading: 'A partner, not a vendor', body: 'We embed with your team, learn how you work, and stay until the results are real.\n\nNo 200-page decks — just clear priorities and hands-on help.', buttonText: 'About us', buttonLink: '/about', side: 'right', bg: 'alt' }),
          b('testimonials', { heading: 'Trusted by great teams', bg: 'default', items: [{ quote: 'Northwind helped us double revenue in 18 months. Their clarity is unmatched.', name: 'Priya Natarajan', role: 'CEO, Brightlane' }, { quote: 'The most practical consultants we have ever worked with.', name: 'Marcus Webb', role: 'COO, Fielder & Co' }, { quote: 'They felt like part of our team from day one.', name: 'Elena Rossi', role: 'Founder, Lumo' }] }),
          b('cta', { heading: 'Ready to grow?', text: 'Book a free 30-minute call and get an honest assessment.', buttonText: 'Book a call', buttonLink: '/contact', bg: 'primary' }),
          foot('Northwind', 'Strategy and growth consulting for modern teams.', [{ label: 'Services', url: '/services' }, { label: 'About', url: '/about' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('services', 'Services', [
          nav('Northwind', 'Book a call'),
          b('hero', { heading: 'Services', subheading: 'Flexible engagements tailored to where you are today.', layout: 'centered', bg: 'alt' }),
          b('pricing', { heading: 'Engagement options', bg: 'default', items: [{ name: 'Advisory', price: '$2,500', period: '/mo', features: 'Monthly strategy session\nEmail support\nQuarterly review', buttonText: 'Get started', buttonLink: '/contact', featured: 'no' }, { name: 'Partner', price: '$7,500', period: '/mo', features: 'Weekly sessions\nHands-on execution\nSlack access\nKPI dashboard', buttonText: 'Get started', buttonLink: '/contact', featured: 'yes' }, { name: 'Project', price: 'Custom', period: '', features: 'Fixed scope\nDedicated team\nClear deliverables', buttonText: 'Talk to us', buttonLink: '/contact', featured: 'no' }] }),
          b('faq', { heading: 'Questions', bg: 'alt', items: [{ q: 'How quickly can we start?', a: 'Usually within two weeks of our first call.' }, { q: 'Do you work remotely?', a: 'Yes — we work with clients worldwide, with on-site visits when useful.' }] }),
          foot('Northwind', 'Strategy and growth consulting for modern teams.', [{ label: 'Services', url: '/services' }, { label: 'About', url: '/about' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('about', 'About', [
          nav('Northwind', 'Book a call'),
          b('text', { heading: 'Our story', body: 'Northwind was founded in 2014 by operators who were tired of advice that never left the slide deck.\n\nToday we are a team of 20 strategists, analysts and coaches working with companies from seed stage to enterprise.', align: 'left', bg: 'default' }),
          b('team', { heading: 'Leadership', columns: '3', bg: 'alt', items: [{ name: 'Daniel Kim', role: 'Managing Partner', photo: img('photo-1507003211169-0a1dd7228f2d', 400) }, { name: 'Sofia Alvarez', role: 'Head of Strategy', photo: img('photo-1494790108377-be9c29b29330', 400) }, { name: 'James Okafor', role: 'Operations Lead', photo: img('photo-1500648767791-00dcc994a43e', 400) }] }),
          foot('Northwind', 'Strategy and growth consulting for modern teams.', [{ label: 'Services', url: '/services' }, { label: 'About', url: '/about' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('contact', 'Contact', [
          nav('Northwind', ''),
          b('contact', { heading: "Let's talk", text: 'Tell us a little about your business and we will get back to you within one working day.', email: 'hello@northwind.example', phone: '+1 (555) 010-2030', address: '100 Market Street\nSan Francisco, CA', showForm: 'yes', formButton: 'Send message', bg: 'default' }),
          foot('Northwind', 'Strategy and growth consulting for modern teams.', [{ label: 'Services', url: '/services' }, { label: 'About', url: '/about' }, { label: 'Contact', url: '/contact' }]),
        ]),
      ],
    },
  },

  {
    key: 'saas',
    name: 'SaaS Launch',
    category: 'Startup',
    description: 'Bold landing page for apps and software products with pricing and FAQ.',
    data: {
      seo: { title: 'Flowly — Project management that flows', description: 'Plan, track and ship work with your team.' },
      theme: { primary: '#7c3aed', background: '#ffffff', surface: '#f6f3ff', text: '#18181b', muted: '#71717a', headingFont: 'Space Grotesk', bodyFont: 'DM Sans', radius: '16' },
      pages: [
        page('', 'Home', [
          nav('Flowly', 'Start free', '#pricing'),
          b('hero', { eyebrow: 'New · AI planning assistant', heading: 'Project management that actually **flows**', subheading: 'Plan sprints, track work and ship faster — all in one beautifully simple workspace.', buttonText: 'Start free trial', buttonLink: '/contact', button2Text: 'See pricing', button2Link: '/pricing', image: img('photo-1460925895917-afdab827c52f', 1600), layout: 'centered', bg: 'default' }),
          b('features', { heading: 'Everything your team needs', subheading: 'Replace five tools with one.', columns: '3', bg: 'alt', items: [{ icon: '🗂️', title: 'Boards & lists', text: 'Organize work your way with flexible views.' }, { icon: '🤖', title: 'AI assistant', text: 'Auto-generate plans and summaries in seconds.' }, { icon: '📊', title: 'Insights', text: 'Real-time dashboards for every project.' }, { icon: '🔗', title: 'Integrations', text: 'Connect GitHub, Slack, Figma and 50+ more.' }, { icon: '🔒', title: 'Enterprise security', text: 'SSO, audit logs and SOC 2 compliance.' }, { icon: '📱', title: 'Mobile apps', text: 'Stay in sync on iOS and Android.' }] }),
          b('imageText', { image: img('photo-1498050108023-c5249f4df085'), heading: 'Built for developers, loved by everyone', body: 'Flowly links your tasks to pull requests and deploys automatically, so status updates write themselves.', side: 'left', bg: 'default' }),
          b('testimonials', { heading: 'Teams ship faster with Flowly', bg: 'alt', items: [{ quote: 'We cut our planning meetings in half.', name: 'Hannah Cole', role: 'Eng Manager, Stackr' }, { quote: 'The cleanest PM tool we have used.', name: 'Omar Haddad', role: 'CTO, Pixelpark' }, { quote: 'Onboarding the whole company took one afternoon.', name: 'Grace Liu', role: 'Ops, Nimbus' }] }),
          b('cta', { heading: 'Start shipping today', text: 'Free for teams up to 5. No credit card required.', buttonText: 'Get started free', buttonLink: '/pricing', bg: 'primary' }),
          foot('Flowly', 'Project management that flows.', [{ label: 'Pricing', url: '/pricing' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('pricing', 'Pricing', [
          nav('Flowly', 'Start free'),
          b('pricing', { heading: 'Plans for teams of every size', subheading: 'Start free, upgrade when you are ready.', bg: 'default', items: [{ name: 'Free', price: '$0', period: '/user', features: 'Up to 5 users\nUnlimited tasks\n2 integrations', buttonText: 'Start free', buttonLink: '/contact', featured: 'no' }, { name: 'Pro', price: '$10', period: '/user/mo', features: 'Unlimited users\nAI assistant\nAll integrations\nInsights', buttonText: 'Try Pro', buttonLink: '/contact', featured: 'yes' }, { name: 'Enterprise', price: 'Custom', period: '', features: 'SSO & SCIM\nAudit logs\nDedicated support', buttonText: 'Contact sales', buttonLink: '/contact', featured: 'no' }] }),
          b('faq', { heading: 'Pricing FAQ', bg: 'alt', items: [{ q: 'Can I cancel anytime?', a: 'Yes, plans are month-to-month.' }, { q: 'Do you offer discounts?', a: 'We offer 50% off for non-profits and education.' }, { q: 'Is my data secure?', a: 'All data is encrypted in transit and at rest.' }] }),
          foot('Flowly', 'Project management that flows.', [{ label: 'Pricing', url: '/pricing' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('contact', 'Contact', [
          nav('Flowly', ''),
          b('contact', { heading: 'Talk to sales', text: 'Questions about Flowly? We reply within a few hours.', email: 'sales@flowly.example', showForm: 'yes', formButton: 'Send', bg: 'default' }),
          foot('Flowly', 'Project management that flows.', [{ label: 'Pricing', url: '/pricing' }, { label: 'Contact', url: '/contact' }]),
        ]),
      ],
    },
  },

  {
    key: 'restaurant',
    name: 'Restaurant',
    category: 'Food & Drink',
    description: 'Warm, elegant site for restaurants and cafés with menu and opening hours.',
    data: {
      seo: { title: 'Olive & Thyme', description: 'Seasonal Mediterranean kitchen.' },
      theme: { primary: '#b45309', background: '#fffbf5', surface: '#f7efe3', text: '#292524', muted: '#78716c', headingFont: 'Playfair Display', bodyFont: 'Lora', radius: '6' },
      pages: [
        page('', 'Home', [
          nav('Olive & Thyme', 'Reserve'),
          b('hero', { eyebrow: 'Seasonal Mediterranean kitchen', heading: 'Simple food, made with love', subheading: 'Fresh ingredients from local farms, cooked over open fire.', buttonText: 'Book a table', buttonLink: '/contact', button2Text: 'View menu', button2Link: '/menu', image: img('photo-1517248135467-4c7edcad34c4', 1800), layout: 'background' }),
          b('imageText', { image: img('photo-1504674900247-0877df9cc836'), heading: 'Our kitchen', body: 'Chef Marco Bellini brings 20 years of coastal cooking to every plate.\n\nOur menu changes with the seasons — always fresh, always local.', buttonText: 'See the menu', buttonLink: '/menu', side: 'left', bg: 'default' }),
          b('gallery', { heading: 'From our table', columns: '3', bg: 'alt', items: [{ src: img('photo-1540189549336-e6e99c3679fe', 800) }, { src: img('photo-1565299624946-b28f40a0ae38', 800) }, { src: img('photo-1414235077428-338989a2e8c0', 800) }, { src: img('photo-1555396273-367ea4eb4db5', 800) }, { src: img('photo-1546069901-ba9599a7e63c', 800) }, { src: img('photo-1551218808-94e220e084d2', 800) }] }),
          b('testimonials', { heading: 'Kind words', bg: 'default', items: [{ quote: 'The best lamb I have had outside of Greece.', name: 'The Daily Table', role: 'Food review' }, { quote: 'Cozy, warm and absolutely delicious.', name: 'Anna B.', role: 'Guest' }] }),
          b('cta', { heading: 'Join us for dinner', text: 'Open Tuesday to Sunday from 5pm.', buttonText: 'Reserve a table', buttonLink: '/contact', bg: 'dark' }),
          foot('Olive & Thyme', '12 Harbour Lane · Open Tue–Sun', [{ label: 'Menu', url: '/menu' }, { label: 'Reservations', url: '/contact' }]),
        ]),
        page('menu', 'Menu', [
          nav('Olive & Thyme', 'Reserve'),
          b('hero', { heading: 'Menu', subheading: 'Changes with the seasons.', layout: 'centered', bg: 'alt' }),
          b('menu', { heading: 'Starters', bg: 'default', items: [{ name: 'Burrata', description: 'Heirloom tomato, basil oil, sourdough', price: '$14' }, { name: 'Grilled octopus', description: 'Chickpea purée, smoked paprika', price: '$18' }, { name: 'Mezze board', description: 'Hummus, baba ganoush, olives, flatbread', price: '$16' }] }),
          b('menu', { heading: 'Mains', bg: 'default', items: [{ name: 'Slow-roast lamb', description: 'Rosemary potatoes, salsa verde', price: '$32' }, { name: 'Sea bream', description: 'Fennel, lemon, capers', price: '$29' }, { name: 'Wild mushroom orzo', description: 'Thyme, parmesan, truffle', price: '$24' }] }),
          b('menu', { heading: 'Desserts', bg: 'default', items: [{ name: 'Olive oil cake', description: 'Mascarpone, citrus', price: '$10' }, { name: 'Baklava', description: 'Pistachio, honey', price: '$9' }] }),
          foot('Olive & Thyme', '12 Harbour Lane · Open Tue–Sun', [{ label: 'Menu', url: '/menu' }, { label: 'Reservations', url: '/contact' }]),
        ]),
        page('contact', 'Reservations', [
          nav('Olive & Thyme', ''),
          b('contact', { heading: 'Reservations', text: 'Book online or call us. Walk-ins welcome at the bar.', email: 'hello@oliveandthyme.example', phone: '(555) 123-4567', address: '12 Harbour Lane\nPortside', hours: 'Tue–Thu 5pm–10pm\nFri–Sat 5pm–11pm\nSun 12pm–9pm', showForm: 'yes', formButton: 'Request booking', bg: 'default' }),
          foot('Olive & Thyme', '12 Harbour Lane · Open Tue–Sun', [{ label: 'Menu', url: '/menu' }, { label: 'Reservations', url: '/contact' }]),
        ]),
      ],
    },
  },

  {
    key: 'portfolio',
    name: 'Creative Portfolio',
    category: 'Portfolio',
    description: 'Minimal dark portfolio for designers, photographers and artists.',
    data: {
      seo: { title: 'Maya Chen — Designer', description: 'Product designer and illustrator.' },
      theme: { primary: '#f97316', background: '#0c0c0e', surface: '#17171a', text: '#f4f4f5', muted: '#a1a1aa', headingFont: 'Montserrat', bodyFont: 'Inter', radius: '4' },
      pages: [
        page('', 'Work', [
          nav('Maya Chen', 'Hire me'),
          b('hero', { eyebrow: 'Product designer · Illustrator', heading: 'I design calm, useful products.', subheading: 'Currently independent. Previously at Studio North and Fieldwork.', buttonText: 'See my work', buttonLink: '#work', button2Text: 'Get in touch', button2Link: '/contact', layout: 'centered', bg: 'default' }),
          b('gallery', { heading: 'Selected work', columns: '2', bg: 'default', items: [{ src: img('photo-1561070791-2526d30994b5', 1000), caption: 'Brand identity — Lumen' }, { src: img('photo-1558655146-9f40138edfeb', 1000), caption: 'App design — Habitly' }, { src: img('photo-1545235617-9465d2a55698', 1000), caption: 'Illustration series' }, { src: img('photo-1586717791821-3f44a563fa4c', 1000), caption: 'Dashboard — Orbit' }] }),
          b('stats', { bg: 'alt', items: [{ value: '9', label: 'Years designing' }, { value: '40+', label: 'Products shipped' }, { value: '3', label: 'Design awards' }] }),
          b('cta', { heading: 'Have a project in mind?', text: "I'm booking projects for next quarter.", buttonText: "Let's talk", buttonLink: '/contact', bg: 'primary' }),
          foot('Maya Chen', '', [{ label: 'Dribbble', url: 'https://dribbble.com' }, { label: 'LinkedIn', url: 'https://linkedin.com' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('about', 'About', [
          nav('Maya Chen', 'Hire me'),
          b('imageText', { image: img('photo-1494790108377-be9c29b29330', 900), heading: 'Hi, I’m Maya.', body: 'I help startups turn complex ideas into simple, beautiful products.\n\nWhen I’m not designing you’ll find me drawing, hiking or making very strong coffee.', side: 'left', bg: 'default' }),
          b('features', { heading: 'What I do', columns: '3', bg: 'alt', items: [{ icon: '✏️', title: 'Product design', text: 'Research, UX, UI and prototyping.' }, { icon: '🎨', title: 'Brand identity', text: 'Logos, systems and guidelines.' }, { icon: '🖌️', title: 'Illustration', text: 'Editorial and product illustration.' }] }),
          foot('Maya Chen', '', [{ label: 'Dribbble', url: 'https://dribbble.com' }, { label: 'LinkedIn', url: 'https://linkedin.com' }, { label: 'Contact', url: '/contact' }]),
        ]),
        page('contact', 'Contact', [
          nav('Maya Chen', ''),
          b('contact', { heading: 'Say hello', text: 'Tell me about your project, timeline and budget.', email: 'maya@example.com', showForm: 'yes', formButton: 'Send', bg: 'default' }),
          foot('Maya Chen', '', [{ label: 'Dribbble', url: 'https://dribbble.com' }, { label: 'LinkedIn', url: 'https://linkedin.com' }, { label: 'Contact', url: '/contact' }]),
        ]),
      ],
    },
  },

  {
    key: 'personal',
    name: 'Personal / Resume',
    category: 'Personal',
    description: 'One-page personal site or online CV with experience and contact.',
    data: {
      seo: { title: 'Alex Rivera', description: 'Software engineer.' },
      theme: { primary: '#0d9488', background: '#ffffff', surface: '#f0fdfa', text: '#134e4a', muted: '#5b7471', headingFont: 'Poppins', bodyFont: 'Inter', radius: '14' },
      pages: [
        page('', 'Home', [
          nav('Alex Rivera', 'Contact', '#contact'),
          b('hero', { eyebrow: 'Hello, I’m', heading: 'Alex Rivera — software engineer', subheading: 'I build fast, accessible web apps. 6 years of experience with TypeScript, React and Node.', buttonText: 'Download CV', buttonLink: '#', button2Text: 'Contact me', button2Link: '#contact', image: img('photo-1507003211169-0a1dd7228f2d', 900), layout: 'split', bg: 'alt' }),
          b('features', { heading: 'Experience', columns: '3', bg: 'default', items: [{ icon: '🏢', title: 'Senior Engineer — Acme', text: '2022–present. Led migration to a design system used by 40 engineers.' }, { icon: '🚀', title: 'Engineer — Rocketship', text: '2019–2022. Built the onboarding flow used by 2M users.' }, { icon: '🎓', title: 'BSc Computer Science', text: 'State University, 2019.' }] }),
          b('text', { heading: 'Skills', body: '**Languages:** TypeScript, Python, Go\n**Frontend:** React, Next.js, CSS\n**Backend:** Node, PostgreSQL, Redis\n**Other:** Accessibility, performance, mentoring', align: 'center', bg: 'alt' }),
          b('contact', { heading: 'Get in touch', text: 'Open to new opportunities.', email: 'alex@example.com', showForm: 'yes', formButton: 'Send', bg: 'default' }),
          foot('Alex Rivera', '', [{ label: 'GitHub', url: 'https://github.com' }, { label: 'LinkedIn', url: 'https://linkedin.com' }]),
        ]),
      ],
    },
  },

  {
    key: 'blank',
    name: 'Blank',
    category: 'Basic',
    description: 'Start from scratch with just a header and footer.',
    data: {
      seo: { title: 'My Website', description: '' },
      theme: { primary: '#4f46e5', background: '#ffffff', surface: '#f5f5f7', text: '#1d1d1f', muted: '#6e6e73', headingFont: 'Inter', bodyFont: 'Inter', radius: '12' },
      pages: [
        page('', 'Home', [
          nav('My Website', ''),
          b('hero', { heading: 'Your headline here', subheading: 'Click any block to edit it.', buttonText: 'Learn more', buttonLink: '#', layout: 'centered', bg: 'default' }),
          foot('My Website', '', []),
        ]),
      ],
    },
  },
];

module.exports = { TEMPLATES };
