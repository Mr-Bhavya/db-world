# Downloaded media artwork

These are existing third-party assets stored locally, not newly designed badges.
They are not covered by the application's own code license.

## NmCT Studio

The project owner confirmed permission to reuse the reference site's media artwork:

- https://itsnmct.netlify.app/releases/drive-2011-64690
- https://itsnmct.netlify.app/releases/ramayana-rise-of-a-legend-2026-656908

Assets: `4k.svg`, `hd.svg`, `hdr.svg`, `hdr10.svg`, `sdr.svg`, `10-bit.svg`,
`ds4k.svg`, `hevc.svg`, `imax-enhanced.svg`, `dolby-vision.svg`,
`dolby-atmos.svg`, `dolby-digital.svg`, `dts-x.svg`, `audio.svg`, `subtitles.svg`.

Inline SVG artwork was exported with its source gradients and locally resolved
paint rules. React color attributes were serialized as SVG attributes. DS4K's
gold plate is the original artwork, not a replacement design. The downloaded
generic HDR artwork is not used for HDR10; HDR10 uses text until matching
artwork is available.

## Wikimedia Commons

These description pages identify the artwork as public-domain simple text or
geometric logos. Trademark restrictions still apply; use identifies reported
media metadata, not certification or endorsement.

| Local asset | Description and provenance |
| --- | --- |
| `imax.svg` | https://commons.wikimedia.org/wiki/File:Imax.svg (Cda stitch) |
| `fhd.svg` | https://commons.wikimedia.org/wiki/File:Full_HD_1080_logo_(Sony).svg (unknown author) |
| `hdr10-plus.svg` | https://commons.wikimedia.org/wiki/File:HDR_10_plus_logo_(black).svg (SVG by Premeditated) |
| `dolby-digital-plus.svg` | https://commons.wikimedia.org/wiki/File:Dolby-Digital-Plus-Logo.svg (unknown author, source Sky) |
| `h264.svg` | https://commons.wikimedia.org/wiki/File:H.264,_MPEG-4_AVC_logo.svg (Tiago Cotrim) |
| `av1.svg` | https://commons.wikimedia.org/wiki/File:AV1_logo_2018.svg (Alliance for Open Media) |

The original SVG files are unchanged. In dark mode, monochrome logos use a CSS
invert treatment. FHD keeps its original lettering and gold fills at a larger
display size. AV1's black lettering uses theme ink while its colored emblem is
preserved. No new logo artwork is drawn.

## Tabler Icons

`2k.svg` and `8k.svg` are the existing `badge-2k` and `badge-8k` icons from
https://github.com/tabler/tabler-icons/tree/main/icons/outline.
Their MIT license and copyright notice are retained in `LICENSE-tabler.txt`.
These are resolution symbols, not official certification logos.

## Accurate labeling

- Each tag shows artwork or text, not both. Artwork has an accessible name and
  title containing the exact format or resolution.
- FHD/1080p and HD/720p use their respective artwork.
- DCI 2K applies to 2048-wide geometry up to 1080 high, not 1440p/QHD.
- Plain IMAX and IMAX Enhanced must remain distinct.
- DS4K describes a downscaled source, not output 4K resolution.
- Dolby Digital artwork must not identify Dolby Digital Plus.
- Show only reported metadata; missing HDR does not imply SDR.
- HDR10, 12-bit, HLG, QHD, TrueHD, DTS and DTS-HD
  currently use readable text, not invented artwork or another format's logo.
- 8-bit is omitted from tags, but remains available in detailed specifications.
- SVGs contain no scripts, external fonts or remote resources.

`MediaFormatBadge` is the shared renderer for record and download tags. Download
rows and hero tags use a borderless artwork strip. Each logo retains its aspect
ratio; compact FHD and H.264 artwork uses more height than wide wordmarks.
Hero artwork uses dark-surface ink independently of the global app theme.
Formats without exact artwork appear in a
separate text line; language and source information use plain labeled rows.

Light surfaces do not use black artwork tiles. For downloaded SVGs with
`currentColor` lettering, the renderer supplies the theme text color in a data
URL while preserving the original paths and gradients. Source assets remain
unchanged. Dark mode uses readable lettering without adding white backing plates.
Download and media-info surfaces use the shared charcoal sheet/card tokens.
Download file rows inherit the sheet surface instead of adding another fill.
Recommended files have a full theme-accent outline and a text marker. Audio
summaries show reported layouts with channel counts, or counts alone when the
layout is unknown.

Player media information uses section navigation with one scrolling content
panel. Desktop and Android landscape show two columns when space permits;
narrow layouts use one. Encoding settings are collapsed by default and expand
into a height-limited area with the full value retained. Download media
information keeps its overview and full specifications, using the same
encoding-settings disclosure.
