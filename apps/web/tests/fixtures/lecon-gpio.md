# Faire clignoter une LED avec un GPIO

Dans cette leçon, vous configurez une **broche GPIO** en sortie, puis vous faites clignoter une LED. Comptez environ _20 minutes_.

## Ce que vous allez apprendre

- Activer l'horloge d'un port GPIO
- Configurer une broche en sortie
- Écrire une boucle avec une temporisation

<callout kind="info">Les exemples utilisent une carte fictive, la « Démo-32 ». Les noms de registres sont inventés pour cet exercice.</callout>

## Le programme

Ouvrez le fichier `main.c` et remplacez son contenu :

```c title="main.c"
#include "demo32.h"

int main(void) {
    CLOCK->ENABLE |= (1u << 0);   /* port A */
    PORTA->MODE |= (1u << 5);     /* broche 5 en sortie */

    while (1) {
        PORTA->OUT ^= (1u << 5);
        delay_ms(500);
    }
}
```

### Étapes

1. Compilez le projet
2. Chargez le programme sur la carte
3. Observez la LED

<callout kind="warning">Débranchez la carte avant de modifier le câblage.</callout>

<callout kind="tip">Si la LED reste éteinte, vérifiez d'abord que l'horloge du port est activée.</callout>

> Une LED a toujours besoin d'une résistance en série.

Pour aller plus loin, consultez la [documentation d'exemple](https://example.com/gpio).

<vlab title="Essayer sur une carte à distance"></vlab>
