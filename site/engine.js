/* Filtering and aggregation for the report, shared by the page and the tests.
 *
 * A plain script with no module syntax so the built site runs from file://.
 * It registers itself on the global object, which is exactly how the tests
 * drive it too.
 *
 * Everything here works on the flat `purchases` of the dataset, plus the orders
 * those purchases belong to: one place decides what a filter means, so a tag
 * chip, a chart bar and a typed query cannot disagree.
 */
(function (root) {
  'use strict';

  var MIN_QUERY_TOKEN = 2;
  var DIACRITICS = /[\u0300-\u036f]/g;
  // An apostrophe is not a word boundary: "D'Addario" is one name, and someone
  // typing "d'addar" means it, not "d" and "addar".
  var APOSTROPHES = /['\u2018\u2019`\u00b4]/g;

  function tokenize(value) {
    if (value == null) return [];
    return String(value)
      .replace(APOSTROPHES, '')
      .normalize('NFKD')
      .replace(DIACRITICS, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .filter(Boolean);
  }

  function yearOf(date) {
    return date ? date.slice(0, 4) : null;
  }

  /**
   * What was bought last comes first, and two lines of the same order keep a
   * settled order — by order number, then by name — so the list never shuffles
   * between one render and the next.
   */
  function newestFirst(left, right) {
    var byDate = String(right.date || '').localeCompare(String(left.date || ''));
    if (byDate) return byDate;
    var byOrder = String(right.orderId || '').localeCompare(String(left.orderId || ''));
    if (byOrder) return byOrder;
    return String(left.name || '').localeCompare(String(right.name || ''));
  }

  function monthOf(date) {
    return date ? date.slice(0, 7) : null;
  }

  /**
   * What happened to an order, coarsely. The shop says it in one long sentence
   * per order — 1 490 different ones in this history — and beside a table only
   * three answers matter: it arrived, it was cancelled, or it is still on its
   * way.
   *
   * "Delivered 3 August · Parcel was handed to resident" is delivered,
   * "Arriving Friday" is not, and Thomann's "Abgeschlossen" is delivered too.
   *
   * An order whose page never said anything has no state: `null`, not "open",
   * because a parcel nobody has heard about has not been shown to be on its way.
   */
  function statusKey(order) {
    var status = String((order && order.status) || '').toLowerCase();
    if (!status.trim()) return null;
    if (/cancel|stornier/.test(status)) return 'cancelled';
    if (/arriv|delivering|order received|replacement|on its way|in transit|shipped|dispatch/.test(status)) return 'open';
    if (/deliver|parcel|package|geliefert|zugestellt|abgeschlossen|complete/.test(status)) return 'delivered';
    return null;
  }

  /**
   * How far back a reader can narrow, in one control instead of one chip per
   * year: what a purchase history is usually asked.
   */
  var PERIODS = [
    { key: '', label: 'all time', days: 0 },
    { key: '90d', label: 'last 90 days', days: 90 },
    { key: '1y', label: 'last year', days: 365 },
    { key: '3y', label: 'last 3 years', days: 1095 },
    { key: '5y', label: 'last 5 years', days: 1825 },
    { key: '10y', label: 'last 10 years', days: 3650 },
  ];

  function periodLabel(key) {
    var found = PERIODS.filter(function (period) { return period.key === key; })[0];
    return found ? found.label : '';
  }

  /** The first date the chosen period keeps, as `YYYY-MM-DD`, or null for all time. */
  function sinceDate(key, now) {
    var period = PERIODS.filter(function (one) { return one.key === key; })[0];
    if (!period || !period.days) return null;
    var start = new Date(now || new Date());
    start.setUTCDate(start.getUTCDate() - period.days);
    return start.toISOString().slice(0, 10);
  }

  /**
   * The rows of a table in the order the reader asked for by clicking a header.
   *
   * @param sort {key, dir} with dir 'asc' or 'desc'; a key the columns do not
   *        know leaves the rows exactly as they came
   * @param columns {key: {value: (row) => any, numeric: boolean}}
   */
  function sortRows(rows, sort, columns) {
    var column = sort && columns[sort.key];
    if (!column) return rows;
    var direction = sort.dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (left, right) {
      var one = column.value(left);
      var other = column.value(right);
      var compared = column.numeric
        ? (Number(one) || 0) - (Number(other) || 0)
        : String(one == null ? '' : one).localeCompare(String(other == null ? '' : other));
      return compared * direction;
    });
  }

  /* ---- the filter ------------------------------------------------------ */

  function emptyFilter() {
    return {
      text: '', mode: 'all', view: 'items', page: 1, rank: 'spend', since: '',
      years: [], months: [], categories: [], brands: [], products: [], statuses: [], payments: [],
      sorts: {},
    };
  }

  /** Accept whatever a URL hash or a click produced and make it filter-shaped. */
  function normaliseFilter(filter) {
    var base = emptyFilter();
    if (!filter) return base;
    base.text = String(filter.text || '').trim();
    base.mode = filter.mode === 'any' ? 'any' : 'all';
    base.view = filter.view === 'orders' ? 'orders' : 'items';
    base.rank = filter.rank === 'piece' ? 'piece' : 'spend';
    base.page = Math.max(1, Number(filter.page) || 1);
    base.since = periodLabel(filter.since) && filter.since ? filter.since : '';
    ['years', 'months', 'categories', 'brands', 'products', 'statuses', 'payments'].forEach(function (key) {
      var value = filter[key];
      if (Array.isArray(value)) base[key] = value.filter(Boolean).map(String);
      else if (value) base[key] = [String(value)];
    });
    var sorts = filter.sorts;
    if (sorts && typeof sorts === 'object') {
      Object.keys(sorts).forEach(function (table) {
        var sort = sorts[table];
        if (!sort || !sort.key) return;
        base.sorts[table] = { key: String(sort.key), dir: sort.dir === 'asc' ? 'asc' : 'desc' };
      });
    }
    return base;
  }

  /** "Gitarren und Bässe" selects everything below it; a deeper path narrows. */
  function inCategory(path, wanted) {
    return path === wanted || path.indexOf(wanted + ' > ') === 0;
  }

  /**
   * What a click on a category chip does to the chosen categories.
   *
   * Choosing a sub-area narrows the choice, it does not add to it: the parent
   * would otherwise keep matching everything beside the child, so "E-Gitarren"
   * would still drag in the strings. The selection therefore never holds a path
   * together with one of its ancestors or descendants, and two siblings are a
   * union.
   */
  function toggleCategory(selected, value) {
    if (selected.indexOf(value) !== -1) {
      return selected.filter(function (one) { return one !== value; });
    }
    return selected
      .filter(function (other) {
        return !inCategory(value, other) && !inCategory(other, value);
      })
      .concat([value]);
  }

  /* A chip is named by the key it filters on; one function per key, so the two
   * can never drift apart (an article without a brand is a chip like any other). */
  var NO_BRAND = '(no brand)';
  var NO_CATEGORY = '(uncategorised)';

  function brandKey(purchase) {
    return purchase.brand || NO_BRAND;
  }

  function categoryKey(purchase) {
    return purchase.path || NO_CATEGORY;
  }

  function productKey(purchase) {
    return purchase.slug || purchase.name;
  }

  function matchesPurchase(purchase, filter, now) {
    if (filter.years.length && filter.years.indexOf(yearOf(purchase.date)) === -1) return false;
    if (filter.months.length && filter.months.indexOf(monthOf(purchase.date)) === -1) return false;
    if (filter.brands.length && filter.brands.indexOf(brandKey(purchase)) === -1) return false;
    if (filter.products.length && filter.products.indexOf(productKey(purchase)) === -1) return false;
    if (filter.categories.length && !filter.categories.some(function (category) {
      return inCategory(categoryKey(purchase), category);
    })) return false;
    // A date the harvest never read cannot be said to be inside the last year.
    if (filter.since && (!purchase.date || purchase.date < sinceDate(filter.since, now))) return false;
    return true;
  }

  /* ---- search ---------------------------------------------------------- */

  var FIELDS = ['name', 'brand', 'categories', 'description', 'order', 'articleNo'];
  var BOOST = { name: 4, brand: 2.5, categories: 2, description: 1, order: 1.5, articleNo: 3 };

  function searchDocument(purchase, position) {
    return {
      position: position,
      name: purchase.name || '',
      brand: purchase.brand || '',
      categories: (purchase.categories || []).join(' '),
      description: purchase.description || '',
      order: purchase.orderNumber || '',
      // An ASIN is something a person can have in hand and type in.
      articleNo: purchase.articleNo || '',
    };
  }

  /** Everything searchable about one purchase, folded to plain lowercase text. */
  function plainText(purchase) {
    return [
      purchase.name,
      purchase.brand,
      (purchase.categories || []).join(' '),
      purchase.description,
      purchase.orderNumber,
      purchase.articleNo,
    ].join(' ')
      .replace(APOSTROPHES, '')
      .normalize('NFKD')
      .replace(DIACRITICS, '')
      .toLowerCase();
  }

  /**
   * What a query asks for: plain words, which are searched the forgiving way, and
   * anything in double quotes, which is asked for exactly as written — `"bass"`
   * is the word bass and never a longer word that begins like it.
   *
   * A quote left open is not a demand nobody could have meant, so it is read as a
   * plain word.
   *
   * @returns {{exact: string[], loose: string[]}}
   */
  function parseQuery(query) {
    var exact = [];
    var loose = String(query == null ? '' : query).replace(/"([^"]*)"/g, function (whole, phrase) {
      if (tokenize(phrase).length) exact.push(phrase);
      return ' ';
    });
    return {
      exact: exact,
      loose: tokenize(loose.replace(/"/g, ' ')).filter(function (word) { return word.length >= MIN_QUERY_TOKEN; }),
    };
  }

  /**
   * @param purchases the dataset's flat purchase rows, in display order; a hit's
   *        `position` indexes this array.
   */
  function createSearch(purchases) {
    var Library = root.MiniSearch;
    if (!Library) throw new Error('MiniSearch is missing: load minisearch.js before engine.js');

    var index = new Library({
      idField: 'position',
      fields: FIELDS,
      searchOptions: { boost: BOOST, prefix: true, combineWith: 'AND' },
    });
    index.addAll(purchases.map(searchDocument));
    var plain = purchases.map(plainText);
    // The same words one space apart, which is what a quoted phrase must hit: a
    // quote cannot be satisfied by a longer word that merely begins the same way.
    var spaced = plain.map(function (text) { return ' ' + tokenize(text).join(' ') + ' '; });

    /** The documents that say these phrases exactly, as whole words, in order. */
    function quotedWanted(phrases) {
      var asked = phrases.map(function (phrase) { return ' ' + tokenize(phrase).join(' ') + ' '; });
      var hits = new Set();
      spaced.forEach(function (text, position) {
        var has = function (phrase) { return text.indexOf(phrase) !== -1; };
        if (asked.every(has)) hits.add(position);
      });
      return hits;
    }

    /**
     * The documents the plain words reach: by their beginning first, then one edit
     * per word, then anywhere inside the words.
     *
     * @returns {{wanted: Set<number>, corrected: boolean, anywhere: boolean}}
     */
    function looseWanted(words, mode) {
      var combineWith = mode === 'any' ? 'OR' : 'AND';
      var results = index.search(words.join(' '), { prefix: true, combineWith: combineWith });
      if (results.length) {
        return { wanted: new Set(results.map(function (result) { return result.id; })), corrected: false, anywhere: false };
      }
      // "git" reaches "Gitarren"; when that finds nothing, one edit per word is
      // allowed, so a misspelt or half-typoed word still lands.
      var forgiven = index.search(words.join(' '), { prefix: true, fuzzy: 0.34, combineWith: combineWith });
      if (forgiven.length) {
        return { wanted: new Set(forgiven.map(function (result) { return result.id; })), corrected: true, anywhere: false };
      }
      // "addar" is not how "D'Addario" begins, but it is inside it, and that is
      // what was meant. Last resort, so a good prefix search is never diluted.
      return { wanted: anywhere(plain, words, mode), corrected: false, anywhere: true };
    }

    /**
     * @param mode 'all' needs every word (default), 'any' one of them; a quoted
     *        phrase is demanded either way, because asking for it exactly is the
     *        one thing the person was sure about.
     * @returns {{wanted: Set<number>|null, words: string[], exact: string[],
     *            corrected: boolean, anywhere: boolean}}
     *          `wanted` null means the query asks for nothing, so nothing is hidden.
     */
    function search(query, mode) {
      var asked = parseQuery(query);
      if (!asked.loose.length && !asked.exact.length) {
        return { wanted: null, words: [], exact: [], corrected: false, anywhere: false };
      }

      var fromWords = asked.loose.length ? looseWanted(asked.loose, mode) : null;
      var fromQuotes = asked.exact.length ? quotedWanted(asked.exact) : null;
      var wanted = fromWords && fromQuotes
        ? new Set(Array.from(fromWords.wanted).filter(function (position) { return fromQuotes.has(position); }))
        : (fromWords ? fromWords.wanted : fromQuotes);

      return {
        wanted: wanted,
        words: asked.loose,
        exact: asked.exact,
        corrected: Boolean(fromWords && fromWords.corrected),
        anywhere: Boolean(fromWords && fromWords.anywhere),
      };
    }

    /** The words as they appear anywhere in a document, not only at its start. */
    function anywhere(texts, words, mode) {
      var hits = new Set();
      texts.forEach(function (text, position) {
        var has = function (word) { return text.indexOf(word) !== -1; };
        if (mode === 'any' ? words.some(has) : words.every(has)) hits.add(position);
      });
      return hits;
    }

    return { search: search, termCount: index.termCount, documentCount: index.documentCount };
  }

  /* ---- paging ---------------------------------------------------------- */

  /**
   * The rows a page holds. A page number past the end is pulled back to the
   * last page rather than showing nothing, so a narrowing filter never lands on
   * an empty page.
   *
   * @returns {{rows: Array, page: number, pages: number, size: number, total: number,
   *            from: number, to: number}} from/to are 1-based, 0 when empty
   */
  function page(rows, { page: wanted = 1, size = 25 } = {}) {
    var total = rows.length;
    var pages = Math.max(1, Math.ceil(total / size));
    var current = Math.min(Math.max(1, Math.trunc(wanted) || 1), pages);
    var start = (current - 1) * size;
    var slice = rows.slice(start, start + size);
    return {
      rows: slice,
      page: current,
      pages: pages,
      size: size,
      total: total,
      from: total ? start + 1 : 0,
      to: total ? start + slice.length : 0,
    };
  }

  /* ---- aggregation ----------------------------------------------------- */

  function addTo(groups, key, purchase, order) {
    var group = groups.get(key);
    if (!group) {
      group = {
        key: key,
        items: 0,
        purchases: 0,
        spend: 0,
        returned: 0,
        orders: new Set(),
        orderTotals: 0,
        years: new Set(),
        topUnit: 0,
      };
      groups.set(key, group);
    }
    var comingBack = purchase.kind === 'credit';
    if (!comingBack) group.items += purchase.qty || 0;
    group.purchases += 1;
    if (comingBack) group.returned += purchase.lineTotal || 0;
    else group.spend += purchase.lineTotal || 0;
    if (!comingBack && purchase.unitPrice > group.topUnit) group.topUnit = purchase.unitPrice;
    if (purchase.date) group.years.add(yearOf(purchase.date));
    if (!group.orders.has(purchase.orderId)) {
      group.orders.add(purchase.orderId);
      group.orderTotals += order && order.kind !== 'credit' ? order.total || 0 : 0;
    }
    return group;
  }

  function finish(groups, { bySpend }) {
    var rows = Array.from(groups.values()).map(function (group) {
      return {
        key: group.key,
        items: group.items,
        purchases: group.purchases,
        spend: round(group.spend),
        returned: round(group.returned),
        orders: group.orders.size,
        orderTotals: round(group.orderTotals),
        years: Array.from(group.years).sort(),
        topUnit: round(group.topUnit),
      };
    });
    rows.sort(bySpend
      ? function (a, b) { return b.spend - a.spend || a.key.localeCompare(b.key); }
      : function (a, b) { return a.key.localeCompare(b.key); });
    return rows;
  }

  /** Top articles ranked by what the article cost in total, or by what one piece cost. */
  function rankProducts(rows, rank) {
    if (rank !== 'piece') return rows;
    return rows.slice().sort(function (a, b) {
      return b.topUnit - a.topUnit || b.spend - a.spend || a.key.localeCompare(b.key);
    });
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  /**
   * Apply a filter and describe what is left.
   *
   * @returns {{
   *   filter: object, purchases: Array, orders: Array,
   *   summary: object, byYear: Array, byMonth: Array, byCategory: Array,
   *   bySubcategory: Array, byBrand: Array, byProduct: Array, byStatus: Array,
   *   byPayment: Array, matches: Set<string>, corrected: boolean, words: string[]
   * }}
   */

  /**
   * What each filter control would keep, given the rest of the filter — the way
   * a facet count has to behave. A group never counts itself: choosing a year
   * must leave the other years their own numbers, or nothing would be left to
   * click next.
   *
   * It is `select` run once per group with that group's own fields cleared, so
   * the number on a button is exactly what the page would show after clicking it.
   */
  function facets(dataset, rawFilter, search, now) {
    var filter = normaliseFilter(rawFilter);
    var groups = {
      years: { clear: ['years', 'months'], read: 'byYear' },
      months: { clear: ['months', 'years'], read: 'byMonth' },
      categories: { clear: ['categories'], read: 'byCategory' },
      subcategories: { clear: ['categories'], read: 'bySubcategory' },
      brands: { clear: ['brands'], read: 'byBrand' },
      statuses: { clear: ['statuses'], read: 'byStatus' },
      payments: { clear: ['payments'], read: 'byPayment' },
    };

    var counted = {};
    Object.keys(groups).forEach(function (group) {
      var without = {};
      Object.keys(filter).forEach(function (key) { without[key] = filter[key]; });
      groups[group].clear.forEach(function (key) { without[key] = []; });
      counted[group] = select(dataset, without, search, now)[groups[group].read];
    });
    return counted;
  }

  function select(dataset, rawFilter, search, now) {
    var filter = normaliseFilter(rawFilter);
    var wanted = null;
    var corrected = false;
    var anywhere = false;
    var words = [];
    var exact = [];
    if (search && filter.text) {
      var found = search.search(filter.text, filter.mode);
      wanted = found.wanted;
      corrected = found.corrected;
      anywhere = Boolean(found.anywhere);
      words = found.words;
      exact = found.exact || [];
    }

    var ordersById = new Map();
    dataset.orders.forEach(function (order) { ordersById.set(order.id, order); });

    var allowedOrders = new Set();
    dataset.orders.forEach(function (order) {
      if (filter.statuses.length && filter.statuses.indexOf(statusKey(order)) === -1) return;
      if (filter.payments.length && filter.payments.indexOf(order.paymentMethod || '—') === -1) return;
      allowedOrders.add(order.id);
    });

    var purchases = dataset.purchases.filter(function (purchase, position) {
      if (!allowedOrders.has(purchase.orderId)) return false;
      if (wanted && !wanted.has(position)) return false;
      return matchesPurchase(purchase, filter, now);
    }).sort(newestFirst);

    var matchedOrderIds = new Set(purchases.map(function (purchase) { return purchase.orderId; }));
    var orders = dataset.orders
      .filter(function (order) { return matchedOrderIds.has(order.id); })
      .slice()
      .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });

    var years = new Map();
    var months = new Map();
    var categories = new Map();
    var subcategories = new Map();
    var brands = new Map();
    var products = new Map();

    purchases.forEach(function (purchase) {
      var order = ordersById.get(purchase.orderId);
      addTo(years, yearOf(purchase.date), purchase, order);
      addTo(months, monthOf(purchase.date), purchase, order);
      addTo(brands, brandKey(purchase), purchase, order);
      addTo(products, productKey(purchase), purchase, order);

      var path = categoryKey(purchase);
      if (!purchase.path) {
        addTo(categories, path, purchase, order);
        addTo(subcategories, path, purchase, order);
        return;
      }
      var levels = path.split(' > ');
      addTo(categories, levels[0], purchase, order);
      addTo(subcategories, levels.slice(0, 2).join(' > '), purchase, order);
    });

    var statuses = new Map();
    var payments = new Map();
    var summary = {
      orders: orders.filter(function (order) { return order.kind !== 'credit'; }).length,
      purchases: purchases.length,
      items: 0,
      spend: 0,
      netSpend: 0,
      orderTotals: 0,
      shipping: 0,
      // Credit notes the harvest matched back to a line. Nobody returns most things,
      // so this stays 0 until an article line carries it.
      returned: 0,
      products: products.size,
      firstDate: null,
      lastDate: null,
      averageOrder: 0,
      // Orders whose page said nothing about what happened to them.
      unstated: 0,
    };
    var dates = [];
    purchases.forEach(function (purchase) {
      summary.items += purchase.qty || 0;
      if (purchase.kind === 'credit') summary.returned += purchase.lineTotal || 0;
      else summary.spend += purchase.lineTotal || 0;
      if (purchase.date) dates.push(purchase.date);
    });
    orders.forEach(function (order) {
      if (order.kind === 'credit') return;
      summary.orderTotals += order.total || 0;
      if (order.shipping) summary.shipping += order.shipping;
      if (statusKey(order)) addOrderGroup(statuses, statusKey(order), order);
      else summary.unstated += 1;
      addOrderGroup(payments, order.paymentMethod || '—', order);
    });
    dates.sort();
    summary.spend = round(summary.spend);
    summary.netSpend = round(summary.spend - summary.returned);
    summary.orderTotals = round(summary.orderTotals);
    summary.shipping = round(summary.shipping);
    summary.returned = round(summary.returned);
    summary.averageOrder = orders.length ? round(summary.orderTotals / orders.length) : 0;
    summary.firstDate = dates[0] || null;
    summary.lastDate = dates[dates.length - 1] || null;

    return {
      filter: filter,
      purchases: purchases,
      orders: orders,
      summary: summary,
      byYear: finish(years, { bySpend: false }).reverse(),
      byMonth: finish(months, { bySpend: false }),
      byCategory: finish(categories, { bySpend: true }),
      bySubcategory: finish(subcategories, { bySpend: true }),
      byBrand: finish(brands, { bySpend: true }),
      byProduct: rankProducts(finish(products, { bySpend: true }), filter.rank),
      byStatus: finishOrderGroups(statuses),
      byPayment: finishOrderGroups(payments),
      matches: matchedOrderIds,
      corrected: corrected,
      anywhere: anywhere,
      words: words,
      exact: exact,
    };
  }

  function addOrderGroup(groups, key, order) {
    var group = groups.get(key) || { key: key, orders: 0, total: 0 };
    group.orders += 1;
    group.total += order.total || 0;
    groups.set(key, group);
  }

  function finishOrderGroups(groups) {
    return Array.from(groups.values())
      .map(function (group) { return { key: group.key, orders: group.orders, orderTotals: round(group.total) }; })
      .sort(function (a, b) { return b.orders - a.orders; });
  }

  root.AmazonEngine = {
    tokenize: tokenize,
    emptyFilter: emptyFilter,
    normaliseFilter: normaliseFilter,
    inCategory: inCategory,
    toggleCategory: toggleCategory,
    matchesPurchase: matchesPurchase,
    brandKey: brandKey,
    categoryKey: categoryKey,
    productKey: productKey,
    statusKey: statusKey,
    PERIODS: PERIODS,
    periodLabel: periodLabel,
    sinceDate: sinceDate,
    sortRows: sortRows,
    facets: facets,
    page: page,
    createSearch: createSearch,
    select: select,
    MIN_QUERY_TOKEN: MIN_QUERY_TOKEN,
  };
})(typeof window !== 'undefined' ? window : globalThis);
