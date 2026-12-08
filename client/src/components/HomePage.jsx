import { useState } from "react";

const QUICK_CATEGORIES = [
  { id: "Electronics", label: "Electronics" },
  { id: "Wallet", label: "Wallets & Bags" },
  { id: "Documents", label: "Documents" },
  { id: "Accessories", label: "Accessories" },
];

export default function HomePage({ onSearchBrowse, onOpenReport }) {
  const [query, setQuery] = useState("");

  function handleSearchSubmit(event) {
    event.preventDefault();
    onSearchBrowse({ query: query.trim(), category: "All" });
  }

  return (
    <main className="home-page">
      <section className="hero-section">
        <div className="hero-grid">
          <div className="hero-left">
            <div className="eyebrow-tag">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                <circle cx="12" cy="11" r="2" />
              </svg>
              <span>COMMUNITY LOST &amp; FOUND · AI POWERED</span>
            </div>

            <h1 className="hero-title">
              Lost
              <br />
              something?
              <br />
              <span className="hero-serif">Start here.</span>
            </h1>

            <p className="hero-subtitle">
              Search neighbourhood reports for lost and found belongings, or
              upload a photograph to help FindMate suggest potential matches.
            </p>

            <form className="hero-search-bar" onSubmit={handleSearchSubmit}>
              <span className="search-leading-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
              </span>
              <input
                type="text"
                aria-label="Search item, landmark or area"
                placeholder="Item, landmark or area"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="submit" className="btn-forest">
                <span>Search</span>
                <span aria-hidden="true">&rarr;</span>
              </button>
            </form>

            <div className="category-chips" aria-label="Quick category filters">
              {QUICK_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className="chip-btn"
                  onClick={() => onSearchBrowse({ query: "", category: cat.id })}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="post-link"
              onClick={() => onOpenReport("lost")}
            >
              Need to post a report? <span aria-hidden="true">&darr;</span>
            </button>
          </div>

          <div className="hero-right">
            <div className="board-illustration" aria-label="The Neighbourhood Board illustration">
              <svg
                className="board-map-lines"
                viewBox="0 0 500 380"
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
              >
                <path
                  d="M0 95 L130 130 L260 65 L410 110 L500 85 M65 0 L130 130 L95 270 L210 340 M260 65 L235 205 L360 265 L500 225 M0 240 L95 270 L235 205 M360 265 L425 380 M180 0 L260 65 M410 110 L360 265"
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="1.5"
                />
                <path
                  d="M55 320 C140 285, 220 250, 315 205 C385 170, 425 130, 455 75"
                  fill="none"
                  stroke="#f4c465"
                  strokeWidth="2.5"
                  strokeDasharray="6 7"
                />
                <circle cx="55" cy="320" r="6" fill="#f4c465" />
                <circle cx="455" cy="75" r="5" fill="#f4c465" />
              </svg>

              <div className="board-pill board-pill-top">
                <span className="pill-ring" aria-hidden="true" />
                <span>THE NEIGHBOURHOOD BOARD</span>
              </div>

              <div className="board-cards-stage">
                <div className="sticky-card sticky-lost">
                  <span className="pin pin-red" aria-hidden="true" />
                  <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <circle cx="8" cy="15" r="4" />
                    <path d="M11 12.2 19 4m-2 2 2.5 2.5M14.5 8.5 17 11" />
                  </svg>
                  <span className="sticky-label">LOST</span>
                </div>

                <div className="sticky-card sticky-found">
                  <span className="pin pin-green" aria-hidden="true" />
                  <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M6 10a6 6 0 0 1 12 0v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-8Z" />
                    <path d="M9 10V7a3 3 0 0 1 6 0v3M9 14h6" />
                  </svg>
                  <span className="sticky-label">FOUND</span>
                </div>
              </div>

              <div className="board-pill board-pill-bottom">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                  <circle cx="12" cy="11" r="2" />
                </svg>
                <span>START CLOSE TO HOME</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="how-section">
        <div className="section-inner">
          <div className="section-heading">
            <span className="eyebrow-muted">HOW FINDMATE WORKS</span>
            <h2>From uploaded photo to verified return</h2>
          </div>

          <div className="steps-grid">
            <article className="step-card">
              <span className="step-num">01</span>
              <h3>Post a Lost or Found Report</h3>
              <p>
                Upload a photograph, note the area, and add a public description
                to help your community.
              </p>
            </article>
            <article className="step-card">
              <span className="step-num">02</span>
              <h3>Smart Potential Matches</h3>
              <p>
                Item photos, descriptions, dates, and locations help surface
                possible matches for people to verify.
              </p>
            </article>
            <article className="step-card">
              <span className="step-num">03</span>
              <h3>Smart Match &amp; Safe Verification</h3>
              <p>
                Review potential lost-and-found matches, then verify item details
                with the other person.
              </p>
            </article>
          </div>
        </div>
      </section>
    </main>
  );
}
