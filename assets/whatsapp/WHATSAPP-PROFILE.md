# WhatsApp Business app setup: Zyqentra Labs (+94 75 189 7004)

This number runs in the WhatsApp Business app on the phone, so Meta only lets the app change the
name, photo, profile and catalog (the Meta web page refuses to save them). Open the app, then
Settings > Business tools. Every text below can be pasted as is.

## Profile (Business tools > Profile)

- **Photo:** `assets/facebook/profile-picture.png` (send it to the phone first, for example by email or Drive)
- **Name:** `Zyqentra Labs` (Meta has already been asked to approve the name change; it can take a few days)
- **Category:** Professional services
- **Description (under 139 characters):** `Web development, AI integrations and digital solutions from Sri Lanka. Let’s build what’s next.`
- **Address:** Sri Lanka (add the city if you want local search)
- **Website:** `https://facebook.com/zyqentralabs` (add the real website when it is live)
- **Email:** add your business email
- **Hours:** set the days and times you answer (the agents' replies are drafts you approve, so honest hours matter)

## Catalog (Business tools > Catalog > Add new item)

Use the pictures in `assets/whatsapp/catalog/` (same file names as the items). Each one shows a
real project of ours in a laptop and phone frame; rebuild them from the live sites with
`node scripts/make-catalog-photos.mjs`. Leave the price empty if the app allows
it (the company rule is not to quote prices); put "Ask for a quote" in the description instead.

| Item name | Description |
|-----------|-------------|
| Website Design & Development | Fast, mobile-friendly websites for Sri Lankan businesses. Ask for a quote. |
| Custom Web Applications | Web apps, portals and dashboards built around how you work. Ask for a quote. |
| AI Integration & Chatbots | AI assistants and chatbots connected to your website and tools. Ask for a quote. |
| Business Process Automation | Automate repetitive work with AI and system integrations. Ask for a quote. |
| E-commerce Websites | Online stores with secure checkout and easy product management. Ask for a quote. |
| Website Maintenance & Support | Updates, security, speed and SEO care for existing sites. Ask for a quote. |

## Messaging tools (Business tools)

- **Greeting message** (to new customers): `Hi, thanks for contacting Zyqentra Labs! Tell us what you want to build (website, web app, AI chatbot or automation) and we will reply shortly.`
- **Away message** (outside hours): `Thanks for your message. We are away right now and will reply when we are back. Leave your name and what you need and we will follow up.`
- **Quick replies:** `/services` with the six service names above; `/quote` with `Happy to help. Please tell us what you need, your timeline and any websites you like, and we will send a quote.`
- **Labels:** New lead, Quote sent, Customer, Support.
- **Short link:** Business tools > Short link, then use it on the Facebook Page action button and the Instagram bio.
