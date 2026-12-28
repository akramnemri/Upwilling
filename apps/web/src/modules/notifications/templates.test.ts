import { describe, expect, it } from "vitest";

import { escapeHtml, LINK_TEMPLATES, MissingTemplateLinkError, renderEmail } from "./templates";

describe("email templates", () => {
  it("renders the test email in French, as HTML and text", () => {
    const email = renderEmail("test", { siteName: "Career Boost" });
    expect(email.subject).toBe("Message de test — Career Boost");
    expect(email.html).toContain('<html lang="fr">');
    expect(email.html).toContain(
      "<p>Ce message confirme que l&#39;envoi des e-mails fonctionne.</p>",
    );
    expect(email.text).toContain("Ce message confirme que l'envoi des e-mails fonctionne.");
    expect(email.text.endsWith("— Career Boost")).toBe(true);
  });

  it("puts the link in both versions of the link templates", () => {
    const url = "https://careerboost.localhost:3000/compte/verification?token=abc";
    for (const template of LINK_TEMPLATES) {
      const email = renderEmail(template, { siteName: "Career Boost", url });
      expect(email.html).toContain(
        '<a href="https://careerboost.localhost:3000/compte/verification?token=abc">',
      );
      expect(email.text).toContain(url);
    }
  });

  it("refuses a link template without an http(s) link", () => {
    expect(() => renderEmail("verifyEmail", { siteName: "UpWilling" })).toThrow(
      MissingTemplateLinkError,
    );
    expect(() =>
      renderEmail("resetPassword", { siteName: "UpWilling", url: "javascript:alert(1)" }),
    ).toThrow(MissingTemplateLinkError);
  });

  it("escapes the site name and the link", () => {
    const email = renderEmail("verifyEmail", {
      siteName: '<b>"Site"</b>',
      url: 'https://example.test/?a=1&b="x"',
    });
    expect(email.html).not.toContain("<b>");
    expect(email.html).toContain("&lt;b&gt;&quot;Site&quot;&lt;/b&gt;");
    expect(email.html).toContain('href="https://example.test/?a=1&amp;b=&quot;x&quot;"');
    expect(escapeHtml("<&>'\"")).toBe("&lt;&amp;&gt;&#39;&quot;");
  });

  it("tells an existing account holder about the sign-up attempt without changing anything", () => {
    const email = renderEmail("accountExists", {
      siteName: "UpWilling Académie",
      url: "http://upwilling.localhost:3000/compte/connexion",
    });
    expect(email.subject).toBe("Vous avez déjà un compte — UpWilling Académie");
    expect(email.text).toContain("Me connecter : http://upwilling.localhost:3000/compte/connexion");
  });

  it("tells the team a form was sent, with its number and nothing about the visitor", () => {
    const contact = renderEmail("contactReceived", { siteName: "Career Boost", reference: "42" });
    expect(contact.subject).toBe("Nouvelle demande de contact n° 42 — Career Boost");
    expect(contact.text).toContain("« Messages reçus »");
    const volunteer = renderEmail("volunteerReceived", {
      siteName: "Career Boost",
      reference: "7",
    });
    expect(volunteer.subject).toBe("Nouvelle candidature bénévole n° 7 — Career Boost");
    const company = renderEmail("inCompanyRequestReceived", {
      siteName: "UpWilling Académie",
      reference: "8",
    });
    expect(company.subject).toBe("Nouvelle demande de formation intra n° 8 — UpWilling Académie");
  });
});
