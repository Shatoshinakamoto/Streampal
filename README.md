# StreamPal

A free movie and TV show browsing website built as a static HTML/JavaScript single-page application. StreamPal uses the TMDB (The Movie Database) API to discover, search, and browse content, with multiple embed server options for viewing.

## Features

- **Movie & TV Show Browsing** - Popular, trending, and categorized content powered by TMDB
- **Genre Channels** - Browse by Action, Comedy, Drama, Horror, Sci-Fi, Animation, Documentary, and Romance
- **Search** - Find any movie or TV show in the TMDB database
- **Bookmarks** - Save your favorite content for quick access (stored locally)
- **Watch History** - Automatically tracks what you've watched
- **Multiple Servers** - Choose from several embed providers for playback
- **Season & Episode Selection** - Full TV show navigation with season/episode pickers
- **Content Reporting** - Report problematic content for moderation review
- **Moderation Panel** - Review reports, manage banned providers (Ctrl+Shift+M)
- **Progressive Web App** - Install as a standalone app on any device
- **Responsive Design** - Works on desktop, tablet, and mobile
- **No Backend Required** - Runs entirely as a static site

## Getting Started

1. Clone the repository
2. Open `index.html` in a browser, or serve with any static file server
3. Browse movies and TV shows from the Home, Movies, TV Shows, or Channels tabs
4. Select content and navigate to the Watch tab to view

## Project Structure

```
index.html          - Main application page (single-page app)
script.js           - Core application logic (TMDB API, navigation, bookmarks, reporting, moderation)
script2.js          - UI animations and logo effects
style.css           - Main stylesheet (dark theme)
styleanimation.css  - CSS keyframe animations
manifest.json       - PWA manifest
pwabuilder-sw.js    - Service worker for PWA support
sitemap.xml         - Sitemap for search engines
assets/             - Images, logos, icons, and fonts
docs/               - Additional documentation
```

## Tech Stack

- **HTML5 / CSS3 / Vanilla JavaScript** - No frameworks or build tools
- **Bootstrap 5.1.3** - Grid and utility classes (CDN)
- **TMDB API v3** - Movie and TV show metadata
- **localStorage** - Bookmarks, watch history, reports, and moderation data
- **Service Worker** - Offline PWA support

## Moderation

StreamPal includes a built-in moderation system:

- **Reporting**: Users can report content from the Watch tab using the Report button
- **Moderation Panel**: Access with `Ctrl+Shift+M` to review reports, resolve or dismiss them, and manage banned providers
- All moderation data is stored in localStorage

## Disclaimer

StreamPal does not host any video content. All media is sourced from third-party embed providers. StreamPal functions as a search and discovery interface powered by the TMDB API. If you have concerns about specific content, please contact the relevant embed provider directly.

## License

This project is licensed under the GNU General Public License v3.0 - see the [LICENSE](LICENSE) file for details.
