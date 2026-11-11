import { describe, expect, it } from 'vitest';
import { type GrantLike, selectedClipIds, suggestedAppClipIds, visibleBundles, visibleClipIds } from './selection.js';

const clips = ['jelly', 'seerr', 'admin', 'nas', 'photos'];
const bundles = [
  { id: 'b-media', slug: 'media', clipIds: ['jelly', 'seerr', 'admin'] },
  { id: 'b-storage', slug: 'storage', clipIds: ['nas', 'photos'] },
  { id: 'b-empty', slug: 'empty', clipIds: [] },
];
const g = (subjectType: 'user' | 'group', subjectId: string, targetType: 'clip' | 'bundle', targetId: string): GrantLike => ({
  subjectType,
  subjectId,
  targetType,
  targetId,
});

const ana = { id: 'ana', isAdmin: false, groupIds: ['family'] };
const admin = { id: 'root', isAdmin: true, groupIds: [] };

describe('visibleClipIds', () => {
  it('admins see everything regardless of grants', () => {
    expect([...visibleClipIds(admin, [], bundles, clips)]).toEqual(clips);
  });

  it('clips without grants are invisible to non-admins', () => {
    expect(visibleClipIds(ana, [], bundles, clips).size).toBe(0);
  });

  it('unions direct grants and group grants', () => {
    const grants = [g('user', 'ana', 'clip', 'jelly'), g('group', 'family', 'clip', 'nas')];
    expect([...visibleClipIds(ana, grants, bundles, clips)].sort()).toEqual(['jelly', 'nas']);
  });

  it('a bundle grant covers its current clips', () => {
    const v = visibleClipIds(ana, [g('group', 'family', 'bundle', 'b-storage')], bundles, clips);
    expect([...v].sort()).toEqual(['nas', 'photos']);
  });

  it('ignores grants for other users and groups', () => {
    const grants = [g('user', 'bob', 'clip', 'jelly'), g('group', 'kids', 'bundle', 'b-media')];
    expect(visibleClipIds(ana, grants, bundles, clips).size).toBe(0);
  });

  it('ignores grants to deleted clips', () => {
    expect(visibleClipIds(ana, [g('user', 'ana', 'clip', 'gone')], bundles, clips).size).toBe(0);
  });
});

describe('visibleBundles', () => {
  const visible = new Set(['jelly', 'seerr', 'nas']);

  it('hides invisible clips inside bundles, drops empty bundles, puts "all" first', () => {
    const out = visibleBundles(bundles, visible, clips);
    expect(out.map((b) => [b.slug, b.clipIds])).toEqual([
      ['all', ['jelly', 'seerr', 'nas']],
      ['media', ['jelly', 'seerr']],
      ['storage', ['nas']],
    ]);
  });

  it('returns nothing when nothing is visible', () => {
    expect(visibleBundles(bundles, new Set(), clips)).toEqual([]);
  });
});

describe('selectedClipIds', () => {
  const visible = new Set(['jelly', 'seerr', 'nas', 'photos']);

  it('unions ticked bundles, only visible clips, in clip order', () => {
    expect(selectedClipIds({ bundles: ['storage', 'media'], optOut: [] }, bundles, visible, clips)).toEqual([
      'jelly',
      'seerr',
      'nas',
      'photos',
    ]);
  });

  it('never includes invisible clips even if a ticked bundle holds them', () => {
    expect(selectedClipIds({ bundles: ['media'], optOut: [] }, bundles, visible, clips)).not.toContain('admin');
  });

  it('"all" selects every visible clip', () => {
    expect(selectedClipIds({ bundles: ['all'], optOut: ['photos'] }, bundles, visible, clips)).toEqual(['jelly', 'seerr', 'nas']);
  });

  it('opt-outs win over bundles', () => {
    expect(selectedClipIds({ bundles: ['media'], optOut: ['seerr'] }, bundles, visible, clips)).toEqual(['jelly']);
  });

  it('ignores unknown bundles and empty selections', () => {
    expect(selectedClipIds({ bundles: ['nope'], optOut: [] }, bundles, visible, clips)).toEqual([]);
    expect(selectedClipIds({ bundles: [], optOut: [] }, bundles, visible, clips)).toEqual([]);
  });
});

describe('suggested apps', () => {
  const visible = new Set(['jelly', 'seerr', 'nas', 'photos']);
  const suggested = new Set(['jelly']);

  it('clips with a suggested app are left out unless opted in', () => {
    expect(selectedClipIds({ bundles: ['media'], optOut: [] }, bundles, visible, clips, suggested)).toEqual(['seerr']);
    expect(selectedClipIds({ bundles: ['media'], optOut: [], optIn: ['jelly'] }, bundles, visible, clips, suggested)).toEqual([
      'jelly',
      'seerr',
    ]);
  });

  it('opt-out still wins over opt-in', () => {
    expect(selectedClipIds({ bundles: ['media'], optOut: ['jelly'], optIn: ['jelly'] }, bundles, visible, clips, suggested)).toEqual([
      'seerr',
    ]);
  });

  it('lists suggested apps for covered clips not installed as web clips', () => {
    expect(suggestedAppClipIds({ bundles: ['media'], optOut: [] }, bundles, visible, clips, suggested)).toEqual(['jelly']);
    expect(suggestedAppClipIds({ bundles: ['media'], optOut: [], optIn: ['jelly'] }, bundles, visible, clips, suggested)).toEqual([]);
    expect(suggestedAppClipIds({ bundles: ['storage'], optOut: [] }, bundles, visible, clips, suggested)).toEqual([]);
  });
});
