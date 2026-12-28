import { Alert, Container, Heading, Section, Text } from "@upwilling/design-system/react";

import type { LegalTemplate } from "../legal-pages";

/** A legal or regulatory page that nobody has written yet (Task 5.2): what it will contain, with its gaps in plain sight. */
export function LegalTemplatePage({ template }: Readonly<{ template: LegalTemplate }>) {
  return (
    <Section spacing="lg" aria-labelledby="titre-page">
      <Container width="prose" className="flex flex-col gap-8">
        <Heading level={1} id="titre-page" size="5xl">
          {template.title}
        </Heading>
        <Alert tone="warning" title="Page en cours de rédaction">
          Les passages entre crochets restent à compléter.
        </Alert>
        {template.sections.map((section) => (
          <section key={section.title} className="flex flex-col gap-3">
            <Heading level={2} size="2xl">
              {section.title}
            </Heading>
            {section.lines.map((line) => (
              <Text key={line}>{line}</Text>
            ))}
          </section>
        ))}
      </Container>
    </Section>
  );
}
