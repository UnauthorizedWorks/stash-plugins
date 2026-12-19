// Each independent UI bundle uses the React instance provided by Stash.
declare const __PLUGIN_ID__: 'stash-completionist' | 'stash-tier-maker';
export const pluginId = __PLUGIN_ID__;
export const api = (window as any).PluginApi;
export const React: typeof import('react') = api.React;
export const { createElement, Fragment, useState, useEffect, useRef, useMemo, useLayoutEffect } = React;
export const PATH = '/plugins/' + pluginId;
