"use client";

import { Button, Heading, Text } from "@upwilling/design-system/react";
import { useState, useSyncExternalStore } from "react";

import { hasRefused, onRefusalChange, saveRefusal } from "./refusal";

/**
 * Lets a visitor refuse the page counters, or accept them again (Task 5.8b). Shown whether or not the site measures its
 * audience, so the choice can be made beforehand.
 *
 * PLACEHOLDER texts: the PO and their legal adviser write the final ones (docs/modules/analytics.md).
 */
export function RefusalButton() {
  const refused = useSyncExternalStore(onRefusalChange, hasRefused, () => false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="flex flex-col items-start gap-3">
      <Heading level={2} id="mesure-audience" size="2xl">
        Mesure d’audience
      </Heading>
      <Text>
        [Texte provisoire, à valider par le PO] Ce site peut compter les pages vues, sans cookie et
        sans identifiant. Votre choix est gardé par ce navigateur, pour ce site seulement.
      </Text>
      <Text role="status">
        {failed
          ? "Votre navigateur n’a pas pu enregistrer ce choix."
          : refused
            ? "Vos visites ne sont pas comptées."
            : "Vous n’avez pas refusé la mesure."}
      </Text>
      <Button
        variant="secondary"
        onClick={() => {
          setFailed(!saveRefusal(!refused));
        }}
      >
        {refused ? "Accepter la mesure" : "Refuser la mesure"}
      </Button>
    </div>
  );
}
