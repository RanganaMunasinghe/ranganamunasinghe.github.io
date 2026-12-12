/* =========================================================
   PROJECTS  —  add your work here, newest first.
   Shows on the home gallery wall (filtered by role) and,
   for role "engineering", as a case study on dev.html.

   role:  "engineering" | "founder" | "web" | "system" | "entrepreneur" | "content" | "art"
          or several at once: ["engineering", "web"]
   image: put the file in /assets and write its path here
   link:  live demo ("" if none)
   code:  GitHub repo URL ("" if private)
   show:  true to display, false to hide without deleting
   caseStudy (engineering only): problem, role, stack[], result, status
   ========================================================= */

window.PROJECTS = [
  {
    title: "Pengo Solutions: Landing Page",
    role: ["engineering", "web"],
    year: "2026",
    summary: "Corporate landing page for Pengo, a Sri Lankan marketing, technology and smart-living company, built in React. Dark hero with floating service cards, client logo slider and stats.",
    tags: ["React", "JavaScript", "Responsive UI", "Live"],
    image: "assets/pengo-landing.webp",
    link: "https://www.pengo.lk/",
    code: "",
    show: true
  },
  {
    id: "pengo-dashboard",
    title: "Pengo Management Dashboard",
    role: "engineering",
    year: "2026",
    summary: "Internal dashboard for a digital agency: tasks, file uploads and email notifications, deployed on Google Cloud.",
    tags: ["Django", "Python", "MySQL", "Cloud Run"],
    image: "assets/illus/pengo-dashboard.svg",
    imageNote: "Illustration. Real screenshots coming.",
    link: "",
    code: "",
    show: true,
    caseStudy: {
      status: "Client project",
      problem: "Pengo, a digital marketing and IT company, needed one internal place to manage team tasks, upload work files and notify people by email, instead of spreading it across chats.",
      role: "Designed the data model and screens, built the Django back end, and handled deployment and cloud storage.",
      stack: ["Django", "Python", "MySQL", "Brevo SMTP", "Google Cloud Run", "Google Cloud Storage"],
      result: "Running on Google Cloud Run with file uploads to Cloud Storage and transactional email through Brevo. Tracked a 403 on the upload API down to Cloud Storage object permissions."
    }
  },
  {
    id: "agency-system",
    title: "Agency Management System",
    role: "engineering",
    year: "2026",
    summary: "System design for running a marketing agency: jobs, content plans and Meta campaign reports in one place.",
    tags: ["System design", "Django", "Data model"],
    image: "assets/illus/agency-system.svg",
    imageNote: "Illustration of the data model.",
    link: "",
    code: "",
    show: true,
    caseStudy: {
      status: "In design",
      problem: "Agencies track employee jobs, content plans and Meta ad performance in separate sheets, so reporting to clients is slow and manual.",
      role: "Gathered requirements and designed the workflow and data model: admin-first content approval, job assignment, and a mixed model where staff log finished work and campaign metrics come in automatically.",
      stack: ["Django", "MySQL", "Meta campaign data", "REST API"],
      result: "Data model covers campaign metrics (reach, impressions, spend, CPC, cost per result, engagement) and page metrics (reactions, link clicks, followers). Build in progress."
    }
  },
  {
    title: "Devrious (Pvt) Ltd",
    role: "founder",
    year: "",
    summary: "Web, software and AI studio. I lead brand, strategy, design and projects.",
    tags: ["Brand", "Strategy", "Design"],
    image: "assets/devrious.webp",
    link: "https://www.devrious.lk/",
    code: "",
    show: true
  },

  /* Hidden until rebuilt properly. */
  {
    title: "Luxury Beauty Salon (to be rebuilt in Spring Boot + React)",
    role: "web",
    year: "",
    summary: "Booking site for a beauty salon.",
    tags: ["HTML", "CSS", "JavaScript"],
    image: "assets/salon.webp",
    link: "",
    code: "",
    show: false
  },
  {
    title: "Product Preview Card (UI practice)",
    role: "web",
    year: "",
    summary: "Responsive product card, built as UI practice.",
    tags: ["React", "UI practice"],
    image: "assets/product-card.webp",
    link: "",
    code: "",
    show: false
  }

  /* Template — copy, fill, and set show: true
  ,{
    id: "booking-system",
    title: "",
    role: "engineering",
    year: "2027",
    summary: "",
    tags: [],
    image: "assets/your-screenshot.webp",
    link: "https://your-live-demo",
    code: "https://github.com/RanganaMunasinghe/your-repo",
    show: true,
    caseStudy: { status: "Personal project", problem: "", role: "", stack: [], result: "" }
  }
  */
];
