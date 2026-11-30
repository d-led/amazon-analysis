/* The report page: one filter object, one render.
 *
 * The state lives in the URL hash, so every view — a search, a year, a category —
 * is a permalink, and the back button walks the questions back.
 */
(function () {
  'use strict';

  var Engine = window.AmazonEngine;
  var DB = window.AMAZON_DB;
  var SHOP = 'https://www.amazon.de/';
  function orderHref(id) { return SHOP + '-/en/your-orders/order-details?orderID=' + id; }
  function productHref(asin) { return SHOP + '-/en/dp/' + asin; }

  if (!Engine || !DB) {
    document.body.innerHTML = '<p class="empty">data.js is missing — run <code>npm run build</code> first.</p>';
    return;
  }

  var search = Engine.createSearch(DB.purchases);
  var universe = Engine.select(DB, {}, search);
  var nameOf = new Map(DB.purchases.map(function (purchase) {
    return [purchase.slug || purchase.name, purchase.name];
  }));
  var pageOf = new Map(DB.orders.map(function (order) { return [order.id, order.pageLocal]; }));
  var productOf = new Map();
  DB.purchases.forEach(function (purchase) { productOf.set(purchase.slug || purchase.name, purchase); });

  var euros = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
  var integers = new Intl.NumberFormat('de-DE');

  var filter;
  var expanded = new Set();
  var lastResult = null;

  /* ---- tiny DOM helpers ------------------------------------------------ */

  function el(tag, props) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      var value = props[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') node.textContent = value;
      else if (key === 'class') node.className = value;
      else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    });
    for (var i = 2; i < arguments.length; i += 1) add(node, arguments[i]);
    return node;
  }

  function add(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (one) { add(node, one); });
    else if (typeof child === 'string' || typeof child === 'number') node.appendChild(document.createTextNode(String(child)));
    else node.appendChild(child);
  }

  /** Replace the contents of a selector's element — or of the element itself. */
  function fill(target, children) {
    var host = typeof target === 'string' ? document.querySelector(target) : target;
    host.textContent = '';
    add(host, children);
    return host;
  }

  function money(value) {
    return value === null || value === undefined ? '—' : euros.format(value);
  }

  /** The amount as the shop wrote it before the euro, for the old orders. */
  function marks(value) {
    return value === null || value === undefined ? '—' : euros.format(value).replace(/\s*€/, '') + ' DEM';
  }

  function count(value) {
    return integers.format(value || 0);
  }

  /* ---- the URL is the state -------------------------------------------- */

  var KEYS = { q: 'text', y: 'years', m: 'months', c: 'categories', b: 'brands', p: 'products', s: 'statuses', w: 'payments' };

  function readHash() {
    var params = new URLSearchParams(location.hash.slice(1));
    var next = Engine.emptyFilter();
    Object.keys(KEYS).forEach(function (short) {
      var value = params.get(short);
      if (!value) return;
      next[KEYS[short]] = short === 'q' ? value : value.split('~').filter(Boolean);
    });
    next.mode = params.get('any') === '1' ? 'any' : 'all';
    next.view = params.get('v') === 'orders' ? 'orders' : 'items';
    next.rank = params.get('r') === 'piece' ? 'piece' : 'spend';
    next.page = Math.max(1, Number(params.get('pg')) || 1);
    next.since = params.get('t') || '';
    next.sorts = readSorts(params.get('sort'));
    return next;
  }

  /** `sort=items:paid:desc,orders:date:desc` — one entry per table that was asked. */
  function readSorts(value) {
    var sorts = {};
    String(value || '').split(',').forEach(function (entry) {
      var parts = entry.split(':');
      if (parts.length !== 3 || !parts[0] || !parts[1]) return;
      sorts[parts[0]] = { key: parts[1], dir: parts[2] === 'asc' ? 'asc' : 'desc' };
    });
    return sorts;
  }

  function writeSorts() {
    return Object.keys(filter.sorts)
      .map(function (table) { return table + ':' + filter.sorts[table].key + ':' + filter.sorts[table].dir; })
      .join(',');
  }

  function writeHash() {
    var params = new URLSearchParams();
    Object.keys(KEYS).forEach(function (short) {
      var value = filter[KEYS[short]];
      if (short === 'q') { if (value) params.set('q', value); return; }
      if (value.length) params.set(short, value.join('~'));
    });
    if (filter.mode === 'any') params.set('any', '1');
    if (filter.view === 'orders') params.set('v', 'orders');
    if (filter.rank === 'piece') params.set('r', 'piece');
    if (filter.since) params.set('t', filter.since);
    if (filter.page > 1) params.set('pg', String(filter.page));
    var sorts = writeSorts();
    if (sorts) params.set('sort', sorts);
    var hash = params.toString();
    history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search);
  }

  filter = readHash();

  /* ---- changing the filter --------------------------------------------- */

  function toggle(key, value) {
    var values = filter[key];
    filter[key] = values.indexOf(value) === -1
      ? values.concat([value])
      : values.filter(function (one) { return one !== value; });
    commit();
  }

  function only(key, value) {
    var alreadyAlone = filter[key].length === 1 && filter[key][0] === value;
    filter[key] = alreadyAlone ? [] : [value];
    commit();
  }

  function remove(key, value) {
    if (key === 'text') {
      filter.text = '';
      document.getElementById('q').value = '';
      commit();
      return;
    }
    if (key === 'since') {
      filter.since = '';
      commit();
      return;
    }
    toggle(key, value);
  }

  function commit(keepPage) {
    if (!keepPage) filter.page = 1;
    writeHash();
    render();
  }

  function reset() {
    filter = Engine.emptyFilter();
    expanded.clear();
    document.getElementById('q').value = '';
    commit();
  }

  /* ---- rendering -------------------------------------------------------- */

  function render() {
    var result = Engine.select(DB, filter, search);
    lastResult = result;
    // What every filter control would keep, given the rest of the filter, so a
    // button never advertises a number it would not deliver.
    var facet = Engine.facets(DB, filter, search);

    renderMeta(result);
    renderToggles();
    renderChips(facet);
    renderActive();
    renderKpis(result);
    renderYearChart(facet);
    renderMonths(result, facet);
    renderCategories(result, facet);
    renderBrands(result, facet);
    renderProducts(result);
    renderPeriods(result);
    renderResults(result);
  }

  function renderToggles() {
    var modes = filter.mode === 'any' ? 'mode-any' : 'mode-all';
    var views = filter.view === 'orders' ? 'view-orders' : 'view-items';
    var ranks = filter.rank === 'piece' ? 'rank-piece' : 'rank-spend';
    ['mode-all', 'mode-any', 'view-items', 'view-orders', 'rank-spend', 'rank-piece'].forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.setAttribute('aria-pressed', (id === modes || id === views || id === ranks) ? 'true' : 'false');
    });
  }

  function renderMeta(result) {
    var meta = DB.meta;
    document.getElementById('dataset-meta').textContent = [
      count(meta.orders) + ' orders',
      (meta.firstDate || '').slice(0, 7) + ' → ' + (meta.lastDate || '').slice(0, 7),
      count(meta.items) + ' articles',
      money(meta.spend) + ' spent',
    ].join(' · ');

    document.getElementById('foot-meta').textContent = 'Generated ' +
      String(meta.generatedAt || '').slice(0, 16).replace('T', ' ') +
      ' · ' + count(meta.completeOrders) + ' of ' + count(meta.orders) + ' orders read in full' +
      ' · ' + count(meta.products) + ' distinct articles';
  }

  /**
   * The chips stay where they are — their number is what the filter does to
   * them — and one that would give nothing is dimmed instead of disappearing.
   */
  function renderChips(facet) {
    var host = document.getElementById('chips');
    host.textContent = '';
    var spendIn = liveBy(facet.years);

    addChipRow(host, 'Years', universe.byYear
      .slice()
      .sort(function (a, b) { return b.key.localeCompare(a.key); })
      .map(function (row) {
        var live = spendIn(row.key);
        return chip(row.key, money(live.spend), filter.years.indexOf(row.key) !== -1, function () { toggle('years', row.key); }, live.items > 0);
      }));

    var areaIn = liveBy(facet.categories);
    addChipRow(host, 'Areas', universe.byCategory.slice(0, 10).map(function (row) {
      return categoryChip(row.key, row.key, areaIn(row.key));
    }));

    var selectedAreas = filter.categories.filter(function (category) { return category.indexOf(' > ') === -1; });
    if (selectedAreas.length === 1) {
      var insideIn = liveBy(facet.subcategories);
      var inside = universe.bySubcategory.filter(function (row) { return row.key.indexOf(selectedAreas[0] + ' > ') === 0; });
      addChipRow(host, 'Inside ' + selectedAreas[0], inside.slice(0, 12).map(function (row) {
        return categoryChip(row.key.split(' > ')[1], row.key, insideIn(row.key));
      }));
    }

    var brandIn = liveBy(facet.brands);
    addChipRow(host, 'Brands', universe.byBrand.slice(0, 10).map(function (row) {
      var live = brandIn(row.key);
      return chip(row.key, money(live.spend), filter.brands.indexOf(row.key) !== -1, function () { toggle('brands', row.key); }, live.items > 0);
    }));

    var statusIn = ordersBy(facet.statuses);
    addChipRow(host, 'Status', universe.byStatus.map(function (row) {
      var live = statusIn(row.key);
      return chip(row.key, count(live.orders) + '×', filter.statuses.indexOf(row.key) !== -1, function () { toggle('statuses', row.key); }, live.orders > 0);
    }).concat([periodSelect(), unstatedNote()]));

    var paymentIn = ordersBy(facet.payments);
    addChipRow(host, 'Paid with', universe.byPayment.map(function (row) {
      var live = paymentIn(row.key);
      return chip(row.key, count(live.orders) + '×', filter.payments.indexOf(row.key) !== -1, function () { toggle('payments', row.key); }, live.orders > 0);
    }));
  }

  /** What one group of a facet says about one key, and nothing when it says nothing. */
  function liveBy(rows) {
    var found = new Map((rows || []).map(function (row) { return [row.key, row]; }));
    return function (key) {
      return found.get(key) || { orders: 0, items: 0, spend: 0 };
    };
  }

  function ordersBy(rows) {
    return liveBy(rows);
  }

  function addChipRow(host, label, chips) {
    if (!chips.length) return;
    host.appendChild(el('div', { class: 'chip-row' }, el('span', { class: 'row-label', text: label }), chips));
  }

  /**
   * The orders whose page never said what happened to them. They are in every
   * other number on this page, so saying nothing about them would be the lie —
   * and saying "open" would be a worse one.
   */
  function unstatedNote() {
    var unseen = universe.summary.unstated || 0;
    if (!unseen) return null;
    return el('span', {
      class: 'row-note',
      title: 'Their order pages carry no delivery or cancellation notice, so no status can be claimed for them',
    }, count(unseen) + ' orders say nothing about their state');
  }

  /**
   * How far back to look, beside the three statuses rather than a chip per year:
   * the question a purchase history is usually asked is "what did I buy lately".
   */
  function periodSelect() {
    var select = el('select', {
      id: 'period',
      class: 'chip period',
      'aria-label': 'How far back to look',
      title: 'Leave out everything bought before this period',
      onchange: function (event) {
        filter.since = event.target.value;
        commit();
      },
    }, Engine.PERIODS.map(function (period) {
      return el('option', { value: period.key, text: period.label, selected: filter.since === period.key ? 'selected' : null });
    }));
    select.value = filter.since;
    return select;
  }

  function categoryChip(label, value, live) {
    return chip(label, money(live.spend), filter.categories.indexOf(value) !== -1, function () {
      filter.categories = Engine.toggleCategory(filter.categories, value);
      commit();
    }, live.items > 0);
  }

  /**
   * A filter button. `enabled` false means the rest of the filter leaves nothing
   * under it: it is shown, dimmed, and says so, because a hidden chip would make
   * the reader wonder whether it ever existed.
   */
  function chip(label, note, pressed, onClick, enabled) {
    var off = enabled === false && !pressed;
    return el('button', {
      type: 'button',
      class: 'chip' + (off ? ' empty' : ''),
      'aria-pressed': pressed ? 'true' : 'false',
      disabled: off ? 'disabled' : null,
      title: off ? 'nothing else in the filter is in this' : null,
      onclick: onClick,
    }, label, note ? el('span', { class: 'count', text: note }) : null);
  }

  var LABELS = {
    text: function (value) { return '“' + value + '”'; },
    years: function (value) { return value; },
    months: function (value) { return value; },
    categories: function (value) { return value; },
    brands: function (value) { return value; },
    products: function (value) { return nameOf.get(value) || value; },
    statuses: function (value) { return 'status: ' + value; },
    payments: function (value) { return 'paid with ' + value; },
  };

  /** A helper for the active-filter pills: a period reads as its own words. */
  LABELS.since = function (value) { return Engine.periodLabel(value); };

  function renderActive() {
    var pills = [];
    Object.keys(LABELS).forEach(function (key) {
      var values = key === 'text' ? (filter.text ? [filter.text] : [])
        : (key === 'since' ? (filter.since ? [filter.since] : []) : filter[key]);
      values.forEach(function (value) {
        pills.push(el('span', { class: 'pill' }, LABELS[key](value),
          el('button', {
            type: 'button',
            title: 'Remove this filter',
            'aria-label': 'Remove ' + value,
            onclick: function () { remove(key, value); },
          }, '×')));
      });
    });
    if (filter.mode === 'any') {
      pills.push(el('span', { class: 'pill' }, 'any of the words',
        el('button', {
          type: 'button',
          title: 'Ask for every word again',
          'aria-label': 'Ask for every word again',
          onclick: function () { filter.mode = 'all'; commit(); },
        }, '×')));
    }
    fill('#active', pills);
  }

  /**
   * The same eight numbers twice: under the search box for the current filter
   * (each card says what it is a part of), and below the tags for the whole
   * harvest, which is the baseline the filter is measured against. With nothing
   * filtered the two rows would be the same row, so only the baseline is shown.
   */
  function renderKpis(result) {
    var host = document.getElementById('kpis-filtered');
    fill('#kpis', kpiCards(universe, '', null));

    var filtering = filter.text || filter.mode === 'any' || filter.since ||
      ['years', 'months', 'categories', 'brands', 'products', 'statuses', 'payments']
        .some(function (key) { return filter[key].length > 0; });

    host.hidden = !filtering;
    fill(host, filtering ? kpiCards(result, ' (filtered)', universe) : []);
  }

  function kpiCards(result, suffix, totals) {
    var summary = result.summary;
    var whole = totals ? totals.summary : null;
    var of = function (text) { return whole ? 'of ' + text : ''; };
    var largest = result.byCategory[0];
    var wholeLargest = totals ? totals.byCategory[0] : null;

    return [
      kpi(count(summary.orders), 'orders' + suffix, of(count(whole && whole.orders))),
      kpi(count(summary.purchases), 'article lines' + suffix, of(count(whole && whole.purchases))),
      kpi(count(summary.items), 'pieces' + suffix, of(count(whole && whole.items))),
      kpi(money(summary.spend), 'spent on articles' + suffix,
        whole ? of(money(whole.spend)) : (DB.meta.unpriced ? count(DB.meta.unpriced) + ' articles without a price' : '')),
      // Nothing came back in most years; a zero here would only be one more number to read.
      summary.returned > 0
        ? kpi(money(summary.returned), 'returned' + suffix, whole && whole.returned ? of(money(whole.returned)) : '')
        : null,
      summary.returned > 0
        ? kpi(money(summary.netSpend), 'spent after returns' + suffix,
          whole ? of(money(whole.netSpend)) : money(summary.spend) + ' − ' + money(summary.returned))
        : null,
      kpi(money(summary.averageOrder), 'average order' + suffix,
        whole ? of(money(whole.averageOrder)) : ''),
      kpi(count(summary.products), 'distinct articles' + suffix, of(count(whole && whole.products))),
      kpi(largest ? largest.key : '—', 'largest area' + suffix,
        largest ? money(largest.spend) + (wholeLargest && wholeLargest.key !== largest.key ? of(money(wholeLargest.spend)) : '') : ''),
    ].filter(Boolean);
  }

  function kpi(value, label, note) {
    return el('div', { class: 'kpi' },
      el('div', { class: 'value', text: value }),
      el('div', { class: 'label', text: label }),
      note ? el('div', { class: 'note', text: note }) : null);
  }

  function renderYearChart(facet) {
    var found = new Map(facet.years.map(function (row) { return [row.key, row]; }));
    var first = Number(String(DB.meta.firstDate || '').slice(0, 4));
    var last = Number(String(DB.meta.lastDate || '').slice(0, 4));

    // A continuous axis: a year with no orders is a gap on the graph, which is a
    // fact about the year, not something to hide by skipping it.
    var years = [];
    if (first && last && last >= first) {
      for (var year = first; year <= last; year += 1) {
        var key = String(year);
        years.push(found.get(key) || { key: key, spend: 0, orderTotals: 0, orders: 0, empty: true });
      }
    }

    columnChart('#by-year', years, {
      // Every year is named: a chart you have to count columns on is not a chart.
      labelEvery: 1,
      label: function (row) { return row.key; },
      pressed: function (row) { return filter.years.indexOf(row.key) !== -1; },
      onClick: function (row) { toggle('years', row.key); },
      describe: function (row) { return row.orders ? count(row.orders) + ' orders' : 'nothing bought'; },
    });
  }

  function renderCategories(result, facet) {
    barPanel('#by-category', facet.categories.slice(0, 12), function (row) {
      return {
        label: row.key,
        value: row.spend,
        note: count(row.items) + ' pieces',
        pressed: filter.categories.indexOf(row.key) !== -1,
        onClick: function () { toggle('categories', row.key); },
      };
    });
  }

  function renderBrands(result, facet) {
    barPanel('#by-brand', facet.brands.slice(0, 12), function (row) {
      return {
        label: row.key,
        value: row.spend,
        note: count(row.items) + ' pieces',
        pressed: filter.brands.indexOf(row.key) !== -1,
        onClick: function () { toggle('brands', row.key); },
      };
    });
  }

  function barPanel(selector, rows, toBar) {
    if (!rows.length) return fill(selector, el('p', { class: 'empty', text: 'Nothing to show for this filter.' }));
    var bars = rows.map(toBar);
    var max = Math.max.apply(null, bars.map(function (bar) { return bar.value || 0; })) || 1;
    fill(selector, bars.map(function (bar) {
      return el('button', {
        type: 'button',
        class: 'bar-row',
        'aria-pressed': bar.pressed ? 'true' : 'false',
        title: bar.label + ' — ' + money(bar.value) + (bar.note ? ' · ' + bar.note : ''),
        onclick: bar.onClick,
      },
      el('span', { class: 'key', text: bar.label }),
      el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: 'width:' + percent(bar.value, max) })),
      el('span', { class: 'amount', text: money(bar.value) }));
    }));
  }

  var PLOT_HEIGHT = 130;

  /**
   * A column graph with a readable axis. Each column is the order total split
   * into articles and shipping, so one graph answers "how much did that year
   * cost me, and how much of it was postage".
   */
  function columnChart(selector, rows, options) {
    if (!rows.length) return fill(selector, el('p', { class: 'empty', text: 'Nothing to show for this filter.' }));

    var wholes = rows.map(function (row) { return Math.max(row.orderTotals || 0, row.spend); });
    var max = Math.max.apply(null, wholes) || 1;

    var gutter = el('div', { class: 'chart-y' }, [
      el('span', { text: compactMoney(max) }),
      el('span', { text: compactMoney(max / 2) }),
      el('span', { text: '0' }),
    ]);

    var plot = el('div', { class: 'chart-plot' }, [
      el('div', { class: 'chart-grid' }),
      el('div', { class: 'chart-cols' }, rows.map(function (row, index) {
        // Thinned labels start at the newest column, so the last year is named.
        var label = (rows.length - 1 - index) % options.labelEvery === 0 ? options.label(row) : '';
        if (row.empty) {
          return el('span', {
            class: 'chart-cell chart-cell--empty' + (options.monthly ? ' chart-cell--month' : ''),
          }, null, el('span', { class: 'chart-label', text: label }));
        }

        var articlesHeight = Math.max(row.spend > 0 ? 2 : 0, Math.round((row.spend / max) * PLOT_HEIGHT));
        var extra = Math.max(0, Math.round(((row.orderTotals || 0) - row.spend) * 100) / 100);
        // Postage is a rounding error against a year of guitars, but it must not
        // vanish entirely: a single pixel still says "there was some".
        var extraHeight = extra > 0 ? Math.max(1, Math.round((extra / max) * PLOT_HEIGHT)) : 0;

        return el('button', {
          type: 'button',
          class: 'chart-cell' + (options.monthly ? ' chart-cell--month' : ''),
          'aria-pressed': options.pressed(row) ? 'true' : 'false',
          title: options.label(row) + ' — ' + money(row.orderTotals || row.spend) + ' paid\n' + columnBreakdown(row, extra) + '\n' + options.describe(row),
          onclick: function () { options.onClick(row); },
        },
        el('span', { class: 'chart-bar' }, [
          el('span', { class: 'bar-articles', style: 'height:' + articlesHeight + 'px' }),
          extraHeight ? el('span', { class: 'bar-shipping', style: 'height:' + extraHeight + 'px' }) : null,
        ]),
        el('span', { class: 'chart-label', text: label }));
      })),
    ]);

    fill(selector, [gutter, plot]);
  }

  /** "x in articles + y shipping", or the discount, when the lines cost more than was paid. */
  function columnBreakdown(row, extra) {
    var spent = money(row.spend) + ' in articles';
    var total = row.orderTotals || 0;
    if (extra > 0) spent += ' + ' + money(extra) + ' shipping';
    else if (row.spend > total + 0.005) spent += ' (' + money(row.spend - total) + ' more than was paid)';
    return row.returned > 0 ? spent + '\n' + money(row.returned) + ' came back' : spent;
  }

  function renderMonths(result, facet) {
    // Every month that is in view, not a tail of it: a month with nothing bought
    // is a gap on the graph, exactly as an empty year is.
    columnChart('#by-month', monthsOf(facet.months), {
      monthly: true,
      labelEvery: 1,
      label: function (row) { return shortMonth(row.key); },
      pressed: function (row) { return filter.months.indexOf(row.key) !== -1; },
      onClick: function (row) { toggle('months', row.key); },
      describe: function (row) { return count(row.orders) + ' orders'; },
    });
  }

  /** Every month from the first to the last one in view, gaps included. */
  function monthsOf(byMonth) {
    var found = new Map(byMonth.map(function (row) { return [row.key, row]; }));
    var keys = byMonth.map(function (row) { return row.key; }).sort();
    if (!keys.length) return [];

    var months = [];
    var cursor = new Date(keys[0] + '-01T00:00:00Z');
    var last = new Date(keys[keys.length - 1] + '-01T00:00:00Z');
    while (cursor <= last) {
      var key = cursor.toISOString().slice(0, 7);
      months.push(found.get(key) || { key: key, spend: 0, returned: 0, orderTotals: 0, orders: 0, empty: true });
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    }
    return months;
  }

  /** '2026-03' reads as 3/26 — short enough for a tick, and unambiguous. */
  function shortMonth(key) {
    var parts = key.split('-');
    return Number(parts[1]) + '/' + parts[0].slice(2);
  }

  /** An axis tick: 1,2k € instead of a full amount. */
  function compactMoney(value) {
    if (!value) return '0';
    if (value >= 1000) {
      var thousands = value / 1000;
      return (thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1)).toString().replace('.', ',') + 'k €';
    }
    return Math.round(value) + ' €';
  }

  function percent(value, max) {
    return Math.max(value > 0 ? 1.5 : 0, (value / max) * 100) + '%';
  }

  function renderProducts(result) {
    // Sorted first, then the first thirty: a sorted table that only sorted the
    // rows it happened to show would lie about what is in it.
    var rows = rowsInOrder('products', result.byProduct).slice(0, 30);
    if (!rows.length) return fill('#by-product', el('p', { class: 'empty', text: 'Nothing to show for this filter.' }));
    var withReturned = result.summary.returned > 0;

    fill('#by-product', [el('tr', {},
      sortHeader('products', 'article'),
      sortHeader('products', 'years'),
      sortHeader('products', 'pieces'),
      sortHeader('products', 'piece'),
      sortHeader('products', 'orders'),
      sortHeader('products', 'spent'),
      withReturned ? el('th', { class: 'num', text: 'Returned' }) : null,
    )].concat(rows.map(function (row) {
      var product = productOf.get(row.key) || {};
      return el('tr', {
        class: 'clickable',
        'aria-pressed': filter.products.indexOf(row.key) !== -1 ? 'true' : 'false',
        onclick: function () { toggle('products', row.key); },
      },
      el('td', {},
        el('span', { text: nameOf.get(row.key) || row.key }),
        el('span', { class: 'sub', text: ' · ' + [product.brand, product.live === false ? 'no longer sold' : ''].filter(Boolean).join(' · ') }),
        articleLink(product),
        product.path ? el('div', { class: 'sub', text: product.path }) : null),
      el('td', { class: 'nowrap', title: row.years.join(', ') }, yearList(row.years)),
      el('td', { class: 'num', text: count(row.items) }),
      el('td', { class: 'num', title: 'the dearest piece of this article', text: money(row.topUnit) }),
      el('td', { class: 'num', text: count(row.orders) }),
      el('td', { class: 'num', text: money(row.spend) }),
      withReturned ? el('td', { class: 'num', text: row.returned ? money(row.returned) : '—' }) : null);
    })));
  }

  /** "2021, 2023" — and "+2" when an article has a long buying history. */
  function yearList(years) {
    if (!years || !years.length) return '—';
    if (years.length <= 4) return years.join(', ');
    return years.slice(0, 4).join(', ') + ' +' + (years.length - 4);
  }

  function renderPeriods(result) {
    if (!result.orders.length) return fill('#periods', el('p', { class: 'empty', text: 'Nothing to show for this filter.' }));

    var rows = [];
    rowsInOrder('periods', result.byYear).forEach(function (year) {
      rows.push(periodRow(year.key, year, 'years'));
      if (filter.years.length === 1) {
        result.byMonth
          .filter(function (month) { return month.key.indexOf(year.key) === 0; })
          .forEach(function (month) { rows.push(periodRow(month.key.slice(5), month, 'months', true)); });
      }
    });

    fill('#periods', [el('tr', {},
      sortHeader('periods', 'period'),
      sortHeader('periods', 'orders'),
      sortHeader('periods', 'pieces'),
      sortHeader('periods', 'spent'),
      el('th', { text: '' }),
    )].concat(rows));
  }

  function periodRow(label, row, key, isMonth) {
    return el('tr', {
      class: 'clickable',
      'aria-pressed': filter[key].indexOf(row.key) !== -1 ? 'true' : 'false',
      onclick: function () { toggle(key, row.key); },
    },
    el('td', {}, el('span', { style: isMonth ? 'padding-left:18px;color:var(--muted)' : null, text: label })),
    el('td', { class: 'num', text: count(row.orders) }),
    el('td', { class: 'num', text: count(row.items) }),
    el('td', { class: 'num', title: money(row.orderTotals) + ' paid', text: money(row.spend) }),
    el('td', {}, el('a', {
      href: '#',
      text: 'only this →',
      onclick: function (event) {
        event.preventDefault();
        event.stopPropagation();
        only(key, row.key);
      },
    })));
  }

  var PAGE_SIZE = { items: 25, orders: 15 };
  function renderResults(result) {
    var rows = rowsInOrder(filter.view === 'orders' ? 'orders' : 'items',
      filter.view === 'orders' ? result.orders : result.purchases);
    var slice = Engine.page(rows, { page: filter.page, size: PAGE_SIZE[filter.view] });
    // The table carries the view it is showing: the columns are laid out per view.
    document.getElementById('results').className = 'table results-table ' + filter.view;

    document.getElementById('results-count').textContent = slice.total
      ? count(slice.total) + (filter.view === 'orders'
        ? (slice.total === 1 ? ' order' : ' orders')
        : (slice.total === 1 ? ' article line' : ' article lines')) +
        ' · ' + money(result.summary.spend) + ' in articles' +
        (result.exact && result.exact.length
          ? ' · exactly ' + result.exact.map(function (phrase) { return '"' + phrase + '"'; }).join(', ')
          : '') +
        (result.anywhere ? ' · matched inside the words, not only at their start' : '')
      : 'nothing';

    if (!slice.total) {
      fill('#results', el('tr', {}, el('td', { colspan: result.summary.returned > 0 ? '8' : '7' }, el('p', { class: 'empty' },
        'Nothing matches this filter. ',
        filter.text && filter.mode === 'all'
          ? el('button', {
            type: 'button',
            class: 'chip',
            title: 'Keep everything either word reaches',
            onclick: function () { filter.mode = 'any'; commit(); },
          }, 'try any word')
          : null,
        ' ',
        el('button', { type: 'button', class: 'chip', onclick: reset }, 'Clear the filters')))));
      return fill('#pager', []);
    }

    var withReturned = result.summary.returned > 0;
    fill('#results', filter.view === 'orders'
      ? orderTable(slice.rows, withReturned)
      : itemTable(slice.rows, withReturned));
    fill('#pager', [
      pagerButton('‹ previous', slice.page - 1, slice.page > 1),
      el('span', { class: 'pager-info', text: 'page ' + count(slice.page) + ' of ' + count(slice.pages) +
        ' · ' + count(slice.from) + '–' + count(slice.to) }),
      pagerButton('next ›', slice.page + 1, slice.page < slice.pages),
    ]);
  }

  function pagerButton(label, target, enabled) {
    return el('button', {
      type: 'button',
      class: 'ghost',
      disabled: enabled ? null : 'disabled',
      onclick: function () {
        filter.page = target;
        commit(true);
      },
    }, label);
  }

  /* ---- tables that sort ------------------------------------------------ */

  /**
   * What each table can be sorted by, and how to read that out of a row. Every
   * column named here gets a header a reader can click.
   */
  var COLUMNS = {
    items: {
      date: { label: 'Date', value: function (purchase) { return purchase.date || ''; } },
      article: { label: 'Article', value: function (purchase) { return purchase.name || ''; } },
      category: { label: 'Category', value: function (purchase) { return purchase.path || ''; } },
      order: { label: 'Order', value: function (purchase) { return purchase.orderNumber || ''; } },
      pieces: { label: 'Pieces', numeric: true, value: function (purchase) { return purchase.qty; } },
      unit: { label: 'Unit', numeric: true, value: function (purchase) { return purchase.unitPrice; } },
      paid: { label: 'Paid', numeric: true, value: function (purchase) { return purchase.lineTotal; } },
    },
    orders: {
      date: { label: 'Date', value: function (order) { return order.date || ''; } },
      order: { label: 'Order', value: function (order) { return order.number || order.id; } },
      articles: { label: 'Articles', numeric: true, value: function (order) { return linesOf(order).length; } },
      pieces: { label: 'Pieces', numeric: true, value: function (order) { return piecesOf(order); } },
      paid: { label: 'Paid', numeric: true, value: function (order) { return order.total || 0; } },
    },
    products: {
      article: { label: 'Article', value: function (row) { return nameOf.get(row.key) || row.key; } },
      years: { label: 'Years', numeric: true, value: function (row) { return (row.years || []).length; } },
      pieces: { label: 'Pieces', numeric: true, value: function (row) { return row.items; } },
      piece: { label: 'Piece', numeric: true, value: function (row) { return row.topUnit; } },
      orders: { label: 'Orders', numeric: true, value: function (row) { return row.orders; } },
      spent: { label: 'Spent', numeric: true, value: function (row) { return row.spend; } },
      returned: { label: 'Returned', numeric: true, value: function (row) { return row.returned || 0; } },
    },
    periods: {
      period: { label: 'Period', value: function (row) { return row.key; } },
      orders: { label: 'Orders', numeric: true, value: function (row) { return row.orders; } },
      pieces: { label: 'Pieces', numeric: true, value: function (row) { return row.items; } },
      spent: { label: 'Spent', numeric: true, value: function (row) { return row.spend; } },
    },
  };

  function linesOf(order) {
    return purchasesOf(order);
  }

  function piecesOf(order) {
    return purchasesOf(order).reduce(function (sum, purchase) { return sum + (purchase.qty || 0); }, 0);
  }

  /** A column header: click it to sort by that column, click again to turn it around. */
  function sortHeader(table, key) {
    var column = COLUMNS[table][key];
    var sort = filter.sorts[table];
    var active = Boolean(sort && sort.key === key);
    return el('th', {
      class: (column.numeric ? 'num ' : '') + 'sortable',
      'aria-sort': active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none',
    }, el('button', {
      type: 'button',
      class: 'sort' + (active ? ' on' : ''),
      title: 'Sort by ' + column.label.toLowerCase() + ' — click again to turn it around',
      onclick: function () { sortBy(table, key); },
    }, column.label, active
      ? el('span', { class: 'sort-arrow', 'aria-hidden': 'true', text: sort.dir === 'asc' ? '↑' : '↓' })
      : null));
  }

  /**
   * The first click on a column shows what a reader wants first: the biggest
   * amount, the latest date, the beginning of the alphabet.
   */
  function sortBy(table, key) {
    var column = COLUMNS[table][key];
    var sort = filter.sorts[table];
    if (sort && sort.key === key) {
      filter.sorts[table] = { key: key, dir: sort.dir === 'asc' ? 'desc' : 'asc' };
    } else {
      filter.sorts[table] = { key: key, dir: column.numeric || key === 'date' ? 'desc' : 'asc' };
    }
    commit();
  }

  function rowsInOrder(table, rows) {
    return Engine.sortRows(rows, filter.sorts[table], COLUMNS[table]);
  }

  function itemTable(purchases, withReturned) {
    return [el('tr', {},
      sortHeader('items', 'date'),
      sortHeader('items', 'article'),
      sortHeader('items', 'category'),
      sortHeader('items', 'order'),
      sortHeader('items', 'pieces'),
      sortHeader('items', 'unit'),
      sortHeader('items', 'paid'),
      withReturned ? el('th', { class: 'num', text: 'Returned' }) : null,
    )].concat(purchases.map(function (purchase) { return itemRow(purchase, withReturned); }));
  }

  function itemRow(purchase, withReturned) {
    var comingBack = purchase.kind === 'credit';
    return el('tr', {
      class: articleHref(purchase) ? 'clickable' : null,
      title: articleHref(purchase) ? 'Open this article' : null,
      onclick: function () { openArticle(purchase); },
    },
    el('td', { class: 'nowrap', text: purchase.date || '—' }),
    el('td', {},
      articleName(purchase),
      purchase.kind === 'credit'
        ? el('span', { class: 'sub', text: ' · returned' })
        : saleNote(purchase),
      purchase.free ? el('span', { class: 'sub', text: ' · already paid, delivered free' }) : null,
      articleLink(purchase)),
    el('td', { class: 'sub', title: purchase.path || '' }, shortPath(purchase)),
    el('td', {}, orderLink(purchase)),
    el('td', { class: 'num', text: comingBack ? '—' : count(purchase.qty) }),
    el('td', { class: 'num' }, money(purchase.unitPrice),
      purchase.originalUnitPrice !== undefined
        ? el('div', { class: 'sub', text: marks(purchase.originalUnitPrice) + ' then' })
        : null,
      showsPriceChange(purchase) ? el('div', { class: 'sub', text: 'now ' + money(purchase.priceNow) }) : null),
    el('td', { class: 'num', text: comingBack ? '—' : money(purchase.lineTotal) }),
    withReturned
      ? el('td', { class: 'num', text: comingBack ? money(purchase.lineTotal) : '—' })
      : null);
  }

  /**
   * The article's name, as somewhere to go: our own document, else the shop's
   * page — a purchase whose page was never read is not a dead end.
   */
  function articleName(purchase) {
    if (purchase.articlePage) {
      return el('a', { href: purchase.articlePage, text: purchase.name,
        onclick: function (event) { event.stopPropagation(); } });
    }
    var shop = shopHref(purchase);
    if (!shop) return el('span', { text: purchase.name });
    return el('a', {
      href: shop,
      target: '_blank',
      rel: 'noreferrer',
      title: 'Open this article on amazon.de',
      text: purchase.name,
      onclick: function (event) { event.stopPropagation(); },
    });
  }

  /**
   * What the shop says about the article today — and nothing when nobody has
   * looked: "no longer sold" about an unread page was the report guessing.
   */
  function saleNote(purchase) {
    if (purchase.live === true) return null;
    if (purchase.retired) return el('span', { class: 'sub', text: ' · no longer sold' });
    if (purchase.live === false) {
      return el('span', { class: 'sub', text: purchase.availability ? ' · not for sale at the moment' : ' · no price on its page' });
    }
    return null;
  }

  /** Only worth a second line when today's price is not the price that was paid. */
  function showsPriceChange(purchase) {
    return purchase.live && purchase.priceNow !== null && purchase.priceNow !== purchase.unitPrice;
  }

  /** The last two levels of the path read best in a column; the title has it all. */
  function shortPath(purchase) {
    if (!purchase.path) return '—';
    return purchase.path.split(' > ').slice(-2).join(' › ');
  }

  function orderLink(purchase) {
    return el('span', { class: 'order-links' },
      el('a', {
        href: orderHref(purchase.orderId),
        target: '_blank',
        rel: 'noreferrer',
        title: 'Open this order on amazon.de',
        text: purchase.orderNumber || purchase.orderId,
        onclick: function (event) { event.stopPropagation(); },
      }),
      pageLink(pageOf.get(purchase.orderId)));
  }

  /** The order document the report wrote for this order — read in place. */
  function pageLink(href) {
    if (!href) return null;
    return el('a', {
      class: 'offline-link',
      href: href,
      title: 'Our own copy of this order — a document you can read or print without the shop',
      text: 'offline',
      onclick: function (event) { event.stopPropagation(); },
    });
  }

  /** The invoice PDF the report carries, when the harvest brought it. */
  function invoiceLink(order) {
    if (!order.invoiceLocal) return null;
    return el('a', {
      class: 'offline-link',
      href: order.invoiceLocal,
      title: 'The invoice the shop issued for this order — the PDF, kept in the report',
      text: 'invoice',
      onclick: function (event) { event.stopPropagation(); },
    });
  }

  /** The article document the report wrote — the offline copy of a product page. */
  function articleLink(purchase) {
    if (!purchase.articlePage) return null;
    return el('a', {
      class: 'offline-link',
      href: purchase.articlePage,
      title: 'Our own copy of this article — what it is, what it costs, when it was bought',
      text: 'offline',
      onclick: function (event) { event.stopPropagation(); },
    });
  }

  /**
   * Where a click on an article goes: our own document first, then the shop's
   * page — which is known from the ASIN, so it is offered even when the article
   * could not be priced or its page was never read. Only a page the shop has
   * taken down is not linked.
   */
  function articleHref(purchase) {
    return purchase.articlePage || shopHref(purchase);
  }

  // Every article that was bought has a document of its own now, harvested page
  // or not, so the shop is the fallback only for an article with no address.

  /** The shop's own page for an article: known from the article number, unless
   *  the shop has taken the page down. */
  function shopHref(purchase) {
    return purchase.slug && !purchase.retired ? productHref(purchase.slug) : null;
  }

  /**
   * A click on an article opens our own document in place; the shop's page, which
   * is not part of the report, opens in a new tab.
   */
  function openArticle(purchase) {
    if (purchase.articlePage) {
      readInPlace(purchase.articlePage);
      return;
    }
    var href = articleHref(purchase);
    if (href) window.open(href, '_blank', 'noreferrer');
  }

  function openOrder(order) {
    if (order.pageLocal) {
      readInPlace(order.pageLocal);
      return;
    }
    window.open(orderHref(order.id), '_blank', 'noreferrer');
  }

  /** Our own documents replace this page, the way a link to them would. */
  function readInPlace(href) {
    window.location.assign(href);
  }

  function orderTable(orders, withReturned) {
    var rows = [];
    orders.forEach(function (order) {
      rows.push(orderRow(order, withReturned));
      if (expanded.has(order.id)) rows.push(orderItems(order, withReturned));
    });

    return [el('tr', {},
      sortHeader('orders', 'date'),
      sortHeader('orders', 'order'),
      sortHeader('orders', 'articles'),
      sortHeader('orders', 'pieces'),
      sortHeader('orders', 'paid'),
      withReturned ? el('th', { class: 'num', text: 'Returned' }) : null,
    )].concat(rows);
  }

  /** The order's own purchases, in dataset order, whatever the filter hides. */
  function purchasesOf(order) {
    return DB.purchases.filter(function (purchase) { return purchase.orderId === order.id; });
  }

  function orderRow(order, withReturned) {
    var all = purchasesOf(order);
    var shown = all.filter(function (purchase) { return Engine.matchesPurchase(purchase, filter); });
    var pieces = shown
      .filter(function (purchase) { return purchase.kind !== 'credit'; })
      .reduce(function (sum, purchase) { return sum + (purchase.qty || 0); }, 0);
    var isCredit = order.kind === 'credit';
    var givenBack = all
      .filter(function (purchase) { return purchase.kind === 'credit'; })
      .reduce(function (sum, purchase) { return sum + (purchase.lineTotal || 0); }, 0);

    return el('tr', {
      class: 'clickable',
      title: 'Open this order — the handle shows what was inside it',
      onclick: function () { openOrder(order); },
    },
    el('td', { class: 'nowrap', text: order.date || '—' }),
    el('td', {},
      el('a', {
        href: orderHref(order.id),
        class: 'order-no',
        target: '_blank',
        rel: 'noreferrer',
        title: 'Open this order on amazon.de',
        text: order.number || order.id,
      }),
      pageLink(order.pageLocal),
      invoiceLink(order),
      isCredit
        ? el('div', { class: 'sub', text: 'credit note' })
        : (order.complete ? null : el('div', { class: 'sub', text: 'details not harvested' }))),
    el('td', {}, el('div', { class: 'summary-line' },
      expandButton(order),
      el('div', { class: 'summary-text' },
        shown.slice(0, 4).map(function (purchase) {
          return el('span', { text: (purchase.qty > 1 ? purchase.qty + '× ' : '') + purchase.name });
        }),
        all.length > shown.length ? el('span', { class: 'sub', text: '+' + count(all.length - shown.length) + ' more' }) : null))),
    el('td', { class: 'num', text: count(pieces) }),
    el('td', { class: 'num', title: isCredit ? 'a credit note pays nothing' : money(order.itemsTotal) + ' in articles' },
      isCredit ? '—' : money(order.total),
      order.currency === 'DEM' ? el('div', { class: 'sub', text: marks(order.originalTotal) }) : null),
    withReturned ? el('td', { class: 'num', text: givenBack ? money(givenBack) : '—' }) : null);
  }

  /**
   * The handle that opens an order: at the start of what it opens, so the eye
   * finds it where the reading begins, and a chevron turned the way the rows go.
   */
  function expandButton(order) {
    var open = expanded.has(order.id);
    return el('button', {
      type: 'button',
      class: 'expand',
      'aria-expanded': open ? 'true' : 'false',
      'aria-label': open ? 'Hide the articles in this order' : 'Show the articles in this order',
      title: open ? 'Hide what is inside' : 'Show what is inside',
      onclick: function (event) {
        event.stopPropagation();
        if (open) expanded.delete(order.id); else expanded.add(order.id);
        renderResults(lastResult);
      },
    }, el('span', { class: 'chevron', 'aria-hidden': 'true' }));
  }

  function orderItems(order, withReturned) {
    return el('tr', { class: 'detail' }, el('td', { colspan: withReturned ? '6' : '5' }, el('ul', { class: 'order-items' },
      purchasesOf(order).map(function (purchase) {
        var inFilter = Engine.matchesPurchase(purchase, filter);
        return el('li', { class: inFilter ? null : 'not-in-filter' },
          purchase.imageLocal || purchase.image
            ? el('img', { src: purchase.imageLocal || purchase.image, alt: '', loading: 'lazy' })
            : el('span'),
          el('div', {},
            el('div', { class: 'name' }, articleName(purchase)),
            purchase.path ? el('div', { class: 'path', text: purchase.path }) : null,
            purchase.description ? el('div', { class: 'path', text: purchase.description }) : null,
            purchase.live
              ? (purchase.priceNow !== null ? el('div', { class: 'path', text: 'costs ' + money(purchase.priceNow) + ' now' }) : null)
              : el('div', { class: 'path', text: 'no longer sold — nothing to link to' }),
            inFilter ? null : el('div', { class: 'off', text: 'this article is outside the current filter' })),
          el('div', { class: 'price', text: (purchase.qty > 1 ? purchase.qty + ' × ' + money(purchase.unitPrice) + ' = ' : '') + money(purchase.lineTotal) }));
      }))));
  }

  /* ---- wiring ----------------------------------------------------------- */

  document.getElementById('q').value = filter.text;
  var typing = null;
  document.getElementById('q').addEventListener('input', function (event) {
    var value = event.target.value;
    clearTimeout(typing);
    typing = setTimeout(function () {
      filter.text = value.trim();
      commit();
    }, 120);
  });

  document.getElementById('reset').addEventListener('click', reset);

  document.getElementById('mode-all').addEventListener('click', function () { filter.mode = 'all'; commit(); });
  document.getElementById('mode-any').addEventListener('click', function () { filter.mode = 'any'; commit(); });

  document.getElementById('view-items').addEventListener('click', function () {
    if (filter.view !== 'items') { filter.view = 'items'; commit(); }
  });
  document.getElementById('view-orders').addEventListener('click', function () {
    if (filter.view !== 'orders') { filter.view = 'orders'; commit(); }
  });

  document.getElementById('rank-spend').addEventListener('click', function () {
    if (filter.rank !== 'spend') { filter.rank = 'spend'; commit(); }
  });
  document.getElementById('rank-piece').addEventListener('click', function () {
    if (filter.rank !== 'piece') { filter.rank = 'piece'; commit(); }
  });

  document.getElementById('theme').addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('amazon-theme', next);
  });

  window.addEventListener('hashchange', function () {
    filter = readHash();
    document.getElementById('q').value = filter.text;
    render();
  });

  var savedTheme = localStorage.getItem('amazon-theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);

  render();
})();
