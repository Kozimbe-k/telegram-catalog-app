'use strict';
const test = require('node:test');
const assert = require('node:assert');

process.env.CATALOG_FOLDERS = 'Силовой тренажер, Кардио; Matrix equipment gym/Беговые дорожки, Нет такой';
process.env.CATALOG_COVERS = 'selectorized = xmh-002a; Кардио=Нет такого; Нет папки=A-1';
const { build } = require('../src/catalog');

const F = (id, name, parentId = null) => ({ id, name, parentId });
const P = (id, folderId, article = '', img = false) => ({ id, name: id, nameUz: '', description: '', descriptionUz: '', article, folderId, images: img ? { sm: 's', lg: 'l' } : null });

test('CATALOG_FOLDERS: only listed folders, in list order, with sub-folders', () => {
  const folders = [
    F('cardio', 'Кардио'), F('c-tread', 'Беговые дорожки', 'cardio'),
    F('power', 'Силовой тренажер'),
    F('matrix', 'Matrix equipment gym'), F('m-tread', 'Беговые дорожки', 'matrix'), F('m-bikes', 'Велотренажеры', 'matrix'),
    F('acc', 'Аксессуар'),
  ];
  const products = [P('p1', 'c-tread'), P('p2', 'power'), P('p3', 'm-tread'), P('p4', 'm-bikes'), P('p5', 'acc'), P('p6', null)];
  const cat = build(folders, products);

  const tops = cat.folders.filter((f) => !f.parentId).map((f) => f.id);
  assert.deepStrictEqual(tops, ['power', 'cardio', 'm-tread']); // list order; path picks Matrix's folder
  assert.deepStrictEqual(cat.folders.find((f) => f.id === 'c-tread').parentId, 'cardio'); // sub-folder kept
  assert.deepStrictEqual([...cat.productById.keys()].sort(), ['p1', 'p2', 'p3']); // others hidden, no "Другое"
});

test('CATALOG_COVERS: a category shows the chosen product photo, parents follow', () => {
  const folders = [F('power', 'Силовой тренажер'), F('sel', 'Selectorized', 'power'), F('cardio', 'Кардио')];
  const products = [P('s3', 'sel', 'S-003', true), P('x2', 'sel', 'XMH-002A', true), P('t1', 'cardio', 'T-1', true)];
  const cat = build(folders, products);
  const cover = (id) => cat.folders.find((f) => f.id === id).cover;
  assert.strictEqual(cover('sel'), 'x2'); // by article, any case and spacing (default would be S-003)
  assert.strictEqual(cover('power'), 'x2'); // the parent tile follows its sub-category
  assert.strictEqual(cover('cardio'), 't1'); // unknown product: default kept
});
