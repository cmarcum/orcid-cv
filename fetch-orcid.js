// CONFIG
const ORCID_ID = '0000-0002-0899-6143'; // Your ORCID ID goes here
const SHOW_JOURNAL_TITLES = true; // set this to true to show journal titles and false to help change the world

// This renders the ORCID record directly to DOM nodes. It intentionally avoids
// XSLTProcessor, which Chrome has removed (https://developer.chrome.com/docs/web-platform/deprecating-xslt)
// and which Firefox/WebKit have also signaled they'll drop.

function localName(el) {
    return el.localName || el.tagName.split(':').pop();
}

// All descendant elements (any depth) with the given local name, in document order.
function findAll(root, name) {
    const out = [];
    const all = root.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
        if (localName(all[i]) === name) out.push(all[i]);
    }
    return out;
}

// All descendant elements matching any of the given local names, in document order
// (replicates XSLT's `A | B` union, which preserves document order across both sets).
function findAllAny(root, names) {
    const set = new Set(names);
    const out = [];
    const all = root.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
        if (set.has(localName(all[i]))) out.push(all[i]);
    }
    return out;
}

// First direct child element with the given local name, or null.
function child(el, name) {
    if (!el) return null;
    for (const c of el.children) {
        if (localName(c) === name) return c;
    }
    return null;
}

function childText(el, name) {
    const c = child(el, name);
    return c ? (c.textContent || '').trim() : '';
}

function h(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
        for (const [key, value] of Object.entries(props)) {
            if (key === 'text') node.textContent = value;
            else if (key === 'html') node.innerHTML = value;
            else node.setAttribute(key, value);
        }
    }
    for (const kid of children || []) {
        if (kid === null || kid === undefined) continue;
        node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return node;
}

function yearRange(entry) {
    const startYear = childText(child(entry, 'start-date'), 'year');
    const endYear = childText(child(entry, 'end-date'), 'year');
    if (!startYear) return '';
    return ` • ${startYear} – ${endYear}`;
}

// Same as yearRange, but falls back to "Present" when there's no end date
// (ported from the Service/Membership template in the old XSLT).
function yearRangeWithPresent(entry) {
    const startYear = childText(child(entry, 'start-date'), 'year');
    const endYear = childText(child(entry, 'end-date'), 'year');
    if (!startYear) return '';
    return ` • ${startYear} – ${endYear || 'Present'}`;
}

function renderOrgSummaryList(entries, { includePresentFallback } = {}) {
    const ul = h('ul');
    entries.forEach((entry) => {
        const orgName = childText(child(entry, 'organization'), 'name');
        const city = childText(child(child(entry, 'organization'), 'address'), 'city');
        const roleTitle = childText(entry, 'role-title');
        const range = includePresentFallback ? yearRangeWithPresent(entry) : yearRange(entry);

        ul.appendChild(h('li', null, [
            h('strong', { text: orgName }),
            city ? ` (${city})` : '',
            h('br'),
            roleTitle,
            range,
        ]));
    });
    return ul;
}

function renderServiceAndMembershipList(entries) {
    const ul = h('ul');
    entries.forEach((entry) => {
        const orgName = childText(child(entry, 'organization'), 'name');
        const roleTitle = childText(entry, 'role-title');
        const department = childText(entry, 'department-name');

        ul.appendChild(h('li', null, [
            h('strong', { text: orgName }),
            h('br'),
            roleTitle,
            department ? `, ${department}` : '',
            yearRangeWithPresent(entry),
        ]));
    });
    return ul;
}

function renderDistinctionAndInvitedList(entries) {
    const ul = h('ul');
    entries.forEach((entry) => {
        const roleTitle = childText(entry, 'role-title');
        const department = childText(entry, 'department-name');
        const orgName = childText(child(entry, 'organization'), 'name');
        const startDate = child(entry, 'start-date');
        const startYear = childText(startDate, 'year');
        const startMonth = childText(startDate, 'month');

        ul.appendChild(h('li', null, [
            h('strong', { text: roleTitle }),
            h('br'),
            department ? `${department}, ` : '',
            orgName,
            (startYear && startMonth) ? ` (${startMonth}/${startYear})` : '',
        ]));
    });
    return ul;
}

function renderWorksList(workSummaries) {
    // Group by normalized (trimmed, lowercased) title, preserving first-seen order,
    // then within each group keep only the earliest-published entry -- this is the
    // same dedup the old XSLT did with its `by-title` key.
    const groups = new Map();
    workSummaries.forEach((ws) => {
        const title = childText(child(ws, 'title'), 'title');
        const key = title.trim().toLowerCase();
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(ws);
    });

    const yearOf = (ws) => {
        const y = parseInt(childText(child(ws, 'publication-date'), 'year'), 10);
        return Number.isFinite(y) ? y : Infinity; // entries missing a year sort last
    };

    const ol = h('ol');
    groups.forEach((dupes) => {
        const earliest = dupes.slice().sort((a, b) => yearOf(a) - yearOf(b))[0];

        const titleEl = child(earliest, 'title');
        const title = childText(titleEl, 'title');

        const externalIdsWrapper = child(earliest, 'external-ids');
        const externalIds = externalIdsWrapper
            ? Array.from(externalIdsWrapper.children).filter((c) => localName(c) === 'external-id')
            : [];
        const doiId = externalIds.find((eid) => childText(eid, 'external-id-type') === 'doi');
        const doi = doiId ? childText(doiId, 'external-id-value') : '';
        const url = childText(earliest, 'url');

        let titleNode;
        if (doi) {
            titleNode = h('a', { href: `https://doi.org/${doi}`, target: '_blank' }, [h('i', { text: title })]);
        } else if (url) {
            titleNode = h('a', { href: url, target: '_blank' }, [h('i', { text: title })]);
        } else {
            titleNode = h('i', { text: title });
        }

        const journal = childText(earliest, 'journal-title');
        const year = childText(child(earliest, 'publication-date'), 'year');

        ol.appendChild(h('li', null, [
            titleNode,
            (SHOW_JOURNAL_TITLES && journal) ? `, ${journal}` : '',
            year ? ` (${year})` : '',
        ]));
    });
    return ol;
}

function renderSection(title, listNode) {
    if (!listNode.children.length) return null;
    return h('section', null, [
        h('h2', { text: title }),
        listNode,
    ]);
}

function renderCV(xml) {
    const root = xml.documentElement;
    const container = h('div', { class: 'cv-container' });

    // Header
    const sourceName = findAll(root, 'source-name')[0];
    const name = sourceName ? sourceName.textContent.trim() : '';
    const identifier = child(root, 'orcid-identifier');
    const orcidUri = childText(identifier, 'uri');
    const orcidPath = childText(identifier, 'path');

    const header = h('header', null, [
        h('h1', null, [' Curriculum Vitae of ', h('br'), name]),
        h('p', { class: 'orcid-id' }, [
            h('a', { href: orcidUri }, [
                h('img', {
                    src: 'https://orcid.org/sites/default/files/images/orcid_16x16.png',
                    alt: 'ORCID iD icon',
                    style: 'width: 16px; height: 16px; vertical-align: middle; margin-right: 4px;',
                }),
                `ORCID: ${orcidPath}`,
            ]),
        ]),
    ]);
    container.appendChild(header);

    const sections = [
        renderSection('Education', renderOrgSummaryList(findAll(root, 'education-summary'))),
        renderSection('Employment', renderOrgSummaryList(findAll(root, 'employment-summary'))),
        renderSection('Service and Memberships', renderServiceAndMembershipList(
            findAllAny(root, ['service-summary', 'membership-summary'])
        )),
        renderSection('Distinctions and Invited Positions', renderDistinctionAndInvitedList(
            findAllAny(root, ['distinction-summary', 'invited-position-summary'])
        )),
        renderSection('Works', renderWorksList(findAll(root, 'work-summary'))),
    ];
    sections.forEach((section) => { if (section) container.appendChild(section); });

    return container;
}

async function loadORCIDCV() {
    const root = document.getElementById('cv-root');
    try {
        const xmlUrl = `https://pub.orcid.org/v3.0/${ORCID_ID}/record`;
        const res = await fetch(xmlUrl, { headers: { Accept: 'application/xml' } });
        if (!res.ok) throw new Error(`ORCID request failed: ${res.status}`);
        const xmlText = await res.text();

        const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
        if (xml.querySelector('parsererror')) throw new Error('Could not parse the ORCID record.');

        const cv = renderCV(xml);
        root.innerHTML = '';
        root.appendChild(cv);
    } catch (err) {
        root.innerHTML = '';
        root.appendChild(h('p', null, [
            "Sorry, this CV couldn't be loaded right now. ",
            h('a', { href: `https://orcid.org/${ORCID_ID}`, target: '_blank' }, ['View the record directly on ORCID →']),
        ]));
        console.error('loadORCIDCV failed:', err);
    }
}

loadORCIDCV();
