'use strict';

const prompts = require('prompts');
const pc = require('picocolors');
const { isTTY, truncate } = require('./ui');

/**
 * Interactive pickers built on `prompts`.
 * All helpers bail out with `null` when not running in a TTY so the CLI
 * degrades gracefully when piped.
 */

// Clean Ctrl+C handling: exit 130 instead of an unhandled rejection.
const onCancel = () => {
  process.stdout.write('\n');
  process.exit(130);
};

async function askMovie(results) {
  if (!isTTY()) return null;
  if (!results.length) return null;

  const choices = results.map((r, i) => ({
    title: truncate(r.title, 60),
    description: `${pc.dim(`#${r.id}`)} · ${r.source || 'cineru'}`,
    value: r,
  }));

  const res = await prompts({
    type: 'select',
    name: 'movie',
    message: 'Select a movie',
    choices,
    initial: 0,
    hint: '↑/↓ navigate · enter to select',
    onCancel,
  });
  return res && res.movie ? res.movie : null;
}

/**
 * Let the user pick a download group (quality) then a host link.
 * @param {{quality: string, links: Array}[]} groups
 * @returns {Promise<{group, link}|null>}
 */
async function askQualityAndHost(groups) {
  if (!isTTY()) return null;
  const withLinks = groups.filter((g) => g.links && g.links.length);
  if (!withLinks.length) return null;

  const groupRes = await prompts({
    type: 'select',
    name: 'group',
    message: 'Select a quality copy',
    choices: withLinks.map((g) => ({
      title: g.quality || pc.dim('(no label)'),
      description: pc.dim(`${g.links.length} hosts`),
      value: g,
    })),
    initial: 0,
    onCancel,
  });
  if (!groupRes || !groupRes.group) return null;

  const group = groupRes.group;
  const linkRes = await prompts({
    type: 'select',
    name: 'link',
    message: 'Select a host',
    choices: group.links.map((l, i) => ({
      title: `${l.host || l.type || 'host'}${l.resolvedUrl ? '  ' + pc.green('✓ resolved') : ''}`,
      description: l.resolvedUrl ? truncate(l.resolvedUrl, 70) : pc.dim('token only'),
      value: i,
    })),
    initial: 0,
    onCancel,
  });
  if (!linkRes) return null;
  return { group, link: group.links[linkRes.link] };
}

async function confirm(message) {
  if (!isTTY()) return true;
  const res = await prompts({
    type: 'confirm',
    name: 'ok',
    message,
    initial: true,
    onCancel,
  });
  return res ? res.ok : false;
}

module.exports = { askMovie, askQualityAndHost, confirm };
