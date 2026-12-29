# Allumer une LED

Dans cette leçon, vous allumez une **LED** avec une carte d’exemple.
Une seule fin de ligne ne coupe pas le paragraphe : il faut une ligne vide.

> [!NOTE]
> La carte et ses registres sont inventés pour l’exemple.

## Préparer le montage

1. Débranchez la carte.
2. Placez la LED :
   - la patte longue vers la broche `5` ;
   - la patte courte vers la *masse*.
3. Rebranchez la carte.

![Une LED reliée à la broche 5 par une résistance](montage-led.png "Le montage terminé")

> [!WARNING]
> N’oubliez pas la résistance : sans elle, la LED grille.

## Écrire le programme

```c title="main.c"
int main(void) {
    LED_PORT->DIR |= (1u << 5);
    LED_PORT->OUT |= (1u << 5);
    while (1) { }
}
```

### Compiler et charger

```bash
make flash
```

> [!TIP]
> En cas d’erreur, relancez la commande après avoir rebranché le câble.

## Pour aller plus loin

[Présentation de la carte](https://www.youtube.com/watch?v=exemple-000 "Vidéo")

[Télécharger la fiche du montage](fiche-montage.pdf)

Le [site d’exemple](https://example.com "Nouvel onglet") donne d’autres idées.

> Ce qui se conçoit bien s’énonce clairement.

> [!VLAB]
> Essayer sur une carte à distance
