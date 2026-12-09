# Kieran's Canvas Improvements

![screenshot of canvas with todos](https://l4.dunkirk.sh/i/8ATkDGWcMDuj.webp)

I got pretty fed up with available canvas extensions on the market so this was made to be a free (forever ^-^) and simple extension that has all the core things I need from canvas: a nicer ui + themes, todos, gpa tracking, and pdfs.
If there are features you are missing or stuff that feels broken please either email me or open up an issue :)

The canonical repo for this is hosted on tangled over at [`https://tangled.org/dunkirk.sh/kierans-canvas`](https://tangled.org/dunkirk.sh/kierans-canvas)

## Install

<p align="center">
    <a href="https://chromewebstore.google.com/detail/fjildnhkcimloofioiokkjbclmhccegg">
        <img src="https://img.shields.io/badge/Get%20it%20on-Chrome%20Web%20Store-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Get it on the Chrome Web Store" />
    </a>
    <a href="https://addons.mozilla.org/firefox/addon/kieran-s-canvas-improvements/">
        <img src="https://img.shields.io/badge/Get%20it%20on-Firefox%20Add--ons-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white" alt="Get it on Firefox Add-ons" />
    </a>
</p>

Or build it yourself:

```sh
bun install
bun run build    # dist/chrome and dist/firefox
```

Then load `dist/chrome` from `chrome://extensions` or `dist/firefox/manifest.json` from `about:debugging`.

## Development

```sh
bun run dev # live reload the unpacked Chrome extension
bun test # unit tests
bun run typecheck
```

<p align="center">
    <img src="https://raw.githubusercontent.com/taciturnaxolotl/carriage/main/.github/images/line-break.svg" />
</p>

<p align="center">
    <i><code>&copy; 2026-present <a href="https://dunkirk.sh">Kieran Klukas</a></code></i>
</p>

<p align="center">
    <a href="https://tangled.org/dunkirk.sh/kierans-canvas/blob/main/LICENSE.md"><img src="https://img.shields.io/static/v1.svg?style=for-the-badge&label=License&message=MIT&logoColor=d9e0ee&colorA=363a4f&colorB=b7bdf8"/></a>
</p>
