# NEURON's fonts on the phone

The same fonts as the desktop (`assets/fonts` at the top of the repo): Manrope for text, Space Grotesk for
titles, IBM Plex Mono for the start-up screen's small line. Each is under the SIL Open Font License
(the `*-OFL.txt` files here).

Flutter cannot read the desktop's woff2 files, and Manrope and Space Grotesk there are variable fonts.
So these are plain TrueType files, one per weight, made from the desktop's files with fontTools 4.69.1:

```python
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

src = '../../assets/fonts/'
def save(font, name):
    font.flavor = None  # plain TrueType
    font.save(name)

for w in (400, 500, 600, 700):
    save(instancer.instantiateVariableFont(TTFont(src + 'manrope-latin.woff2'), {'wght': w}), f'Manrope-{w}.ttf')
for w in (500, 600, 700):
    save(instancer.instantiateVariableFont(TTFont(src + 'space-grotesk-latin.woff2'), {'wght': w}), f'SpaceGrotesk-{w}.ttf')
for w in (400, 500):
    save(TTFont(src + f'ibm-plex-mono-{w}-latin.woff2'), f'IBMPlexMono-{w}.ttf')
```

Like the desktop's, they hold Latin letters only; other scripts fall back to the phone's own font.
