import { useState } from "react";
import { apiPatch, apiPost, apiRequest } from "../services/api";
import ReportImage from "./ReportImage";

function contactMethod(contact) {
  if (!contact) {
    return null;
  }
  return [contact.email, contact.phone].filter(Boolean);
}

export default function VerificationModal({
  initialVerification,
  lostReport,
  foundReport,
  onClose,
}) {
  const [verification, setVerification] = useState(initialVerification);
  const [answers, setAnswers] = useState({});
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isFinder = verification.role === "foundOwner";
  const allAnswered =
    verification.questions.length > 0 &&
    verification.questions.every((question) => verification.answers[question.id]);
  const reviewed =
    verification.status === "verified" ||
    verification.status === "not_verified";

  async function runAction(action) {
    setBusy(true);
    setError("");
    try {
      const response = await action();
      setVerification(response?.data || response);
    } catch (actionError) {
      setError(
        actionError?.message ||
          "This step could not be completed. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleGenerateQuestions() {
    return runAction(() =>
      apiPost(`/api/verifications/${verification.id}/questions`, {})
    );
  }

  function handleAnswer(questionId) {
    return runAction(() =>
      apiRequest(
        `/api/verifications/${verification.id}/answers/${encodeURIComponent(
          questionId
        )}`,
        { method: "PUT", body: { answer: answers[questionId] || "" } }
      ).then((response) => {
        setAnswers((current) => ({ ...current, [questionId]: "" }));
        return response;
      })
    );
  }

  function handleReview(decision) {
    return runAction(() =>
      apiPatch(`/api/verifications/${verification.id}/review`, { decision })
    );
  }

  function handleContactConsent(consent) {
    return runAction(() =>
      apiPatch(`/api/verifications/${verification.id}/contact`, {
        consent,
        phone,
      })
    );
  }

  const lostContact = contactMethod(verification.contacts?.lostOwner);
  const foundContact = contactMethod(verification.contacts?.foundOwner);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verification-title"
      onClick={onClose}
    >
      <section
        className="modal-card verification-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow-muted">SAFE OWNERSHIP CHECK</span>
            <h2 id="verification-title">Potential match</h2>
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label="Close verification"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <p className="verification-safety-note">
          This is only a potential match. Verify ownership before arranging a
          return, and never share passwords, full card numbers, or ID numbers.
        </p>

        <div className="verification-report-pair">
          {[lostReport, foundReport].map((report) => (
            <article className="verification-report-card" key={report.id}>
              <ReportImage
                reportId={report.id}
                hasImage={report.hasImage}
                alt={`${report.title || "Reported item"} photo`}
                className="verification-report-image"
              />
              <div>
                <span
                  className={`type-badge ${
                    report.type === "lost" ? "badge-lost" : "badge-found"
                  }`}
                >
                  {report.type === "lost" ? "LOST ITEM" : "FOUND ITEM"}
                </span>
                <h3>{report.title}</h3>
                <p>{report.description || "No public description provided."}</p>
              </div>
            </article>
          ))}
        </div>

        <section className="verification-questions">
          <div className="verification-section-heading">
            <div>
              <h3>Ownership questions</h3>
              <p>
                {isFinder
                  ? "Questions help the person who lost the item verify it privately."
                  : "Answer the finder’s questions without sharing sensitive account details."}
              </p>
            </div>
            {isFinder && verification.questions.length === 0 && (
              <button
                type="button"
                className="btn-pill btn-forest"
                onClick={handleGenerateQuestions}
                disabled={busy}
              >
                {busy ? "Preparing..." : "Ask AI to prepare questions"}
              </button>
            )}
          </div>

          {verification.aiNote && (
            <div className="alert alert-warning" role="status">
              {verification.aiNote}
            </div>
          )}

          {verification.questions.length === 0 ? (
            <p className="verification-empty">
              {isFinder
                ? "Create a few safe questions based on the found item before contacting the claimant."
                : "The finder has not sent any questions yet. You will see them here."}
            </p>
          ) : (
            <div className="verification-question-list">
              {verification.questions.map((question, index) => {
                const answer = verification.answers[question.id];
                return (
                  <article className="verification-question" key={question.id}>
                    <span className="verification-question-number">
                      Question {index + 1}
                    </span>
                    <p>{question.text}</p>
                    {isFinder ? (
                      <div className="verification-answer">
                        <span className="meta-label">Claimant&apos;s answer</span>
                        <p>
                          {answer ||
                            "Waiting for the person who lost the item to answer."}
                        </p>
                      </div>
                    ) : (
                      <div className="verification-answer-form">
                        {answer ? (
                          <div className="verification-answer">
                            <span className="meta-label">Your answer</span>
                            <p>{answer}</p>
                          </div>
                        ) : (
                          <>
                            <textarea
                              rows="2"
                              maxLength={500}
                              aria-label={`Answer question ${index + 1}`}
                              placeholder="Describe a detail only the owner would know..."
                              value={answers[question.id] || ""}
                              onChange={(event) =>
                                setAnswers((current) => ({
                                  ...current,
                                  [question.id]: event.target.value,
                                }))
                              }
                              disabled={busy || reviewed}
                            />
                            <button
                              type="button"
                              className="btn-pill btn-outline"
                              onClick={() => handleAnswer(question.id)}
                              disabled={
                                busy || (answers[question.id] || "").trim().length < 3
                              }
                            >
                              {busy ? "Sending..." : "Send answer"}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {isFinder && allAnswered && !reviewed && (
            <div className="verification-review-actions">
              <p>Review the answers and make the ownership decision yourself.</p>
              <button
                type="button"
                className="btn-pill btn-outline"
                onClick={() => handleReview("not_verified")}
                disabled={busy}
              >
                I can&apos;t verify ownership
              </button>
              <button
                type="button"
                className="btn-pill btn-forest"
                onClick={() => handleReview("verified")}
                disabled={busy}
              >
                Mark ownership verified
              </button>
            </div>
          )}

          {verification.status === "verified" && (
            <div className="alert alert-success" role="status">
              The finder marked the ownership details as verified. This does
              not automatically mark the item as returned.
            </div>
          )}
          {verification.status === "not_verified" && (
            <div className="alert alert-info" role="status">
              The finder could not verify ownership from these answers. No
              contact details have been shared.
            </div>
          )}
        </section>

        {verification.status === "verified" && (
          <section className="verification-contact">
            <h3>Share contact details</h3>
            {verification.contacts ? (
              <div className="verification-contact-grid">
                {[
                  ["Person who lost it", lostContact],
                  ["Finder", foundContact],
                ].map(([label, methods]) => (
                  <div className="detail-box" key={label}>
                    <span className="meta-label">{label}</span>
                    {methods?.length ? (
                      methods.map((method) => (
                        <a
                          key={method}
                          href={
                            method.includes("@")
                              ? `mailto:${method}`
                              : `tel:${method.replace(/[^\d+]/g, "")}`
                          }
                        >
                          {method}
                        </a>
                      ))
                    ) : (
                      <span>No contact method shared.</span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <p>
                  Your email or optional phone number stays private until both
                  people choose to share. Email is shared only if your account
                  email is verified.
                </p>
                <div className="field">
                  <label htmlFor="verification-phone">
                    Phone number <span className="label-hint">(optional)</span>
                  </label>
                  <input
                    id="verification-phone"
                    type="tel"
                    autoComplete="tel"
                    maxLength={24}
                    placeholder="+1 555 123 4567"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    disabled={busy || verification.contactConsent.yours}
                  />
                </div>
                {verification.contactConsent.yours ? (
                  <div className="verification-review-actions">
                    <p>
                      Your consent is saved. Contact details remain hidden
                      until the other person agrees too.
                    </p>
                    <button
                      type="button"
                      className="btn-pill btn-outline"
                      onClick={() => handleContactConsent(false)}
                      disabled={busy}
                    >
                      Withdraw consent
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-pill btn-forest"
                    onClick={() => handleContactConsent(true)}
                    disabled={busy}
                  >
                    {busy ? "Saving..." : "I agree to share my contact"}
                  </button>
                )}
              </>
            )}
          </section>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="modal-footer-actions">
          <button
            type="button"
            className="btn-pill btn-outline"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </section>
    </div>
  );
}
