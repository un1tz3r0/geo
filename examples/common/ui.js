// examples/common/ui.js — a tiny declarative control panel.
//
// Build a panel from a spec array; each control reports changes through one `onChange`
// callback. Keeps the demos free of hand-rolled DOM wiring.
//
// Control specs:
//   { type:'toggle',  id, label, value }                       → checkbox  (boolean)
//   { type:'slider',  id, label, min, max, step, value, fmt }  → range     (number)
//   { type:'select',  id, label, options:[...|{value,label}], value }      (string)
//   { type:'button',  id, label }                              → button    (fires onChange(id))
//   { type:'readout', id, label, value }                       → live text (set via setReadout)
//   { type:'group',   label }                                  → section heading
//
// makePanel(container, spec, onChange) → {
//   values,                 // live map id → current value
//   get(id), set(id, v),    // read / programmatically set a control
//   setReadout(id, text),   // update a readout's text
// }

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

export function makePanel(container, spec, onChange = () => {}) {
  const values = {};
  const controls = {}; // id → { input, readoutNode, valueLabel, kind }

  function fire(id) {
    onChange(id, values[id], values);
  }

  for (const item of spec) {
    if (item.type === 'group') {
      container.append(el('div', { class: 'ui-group', text: item.label }));
      continue;
    }
    if (item.type === 'button') {
      const btn = el('button', { class: 'ui-btn', type: 'button', text: item.label });
      btn.addEventListener('click', () => fire(item.id));
      container.append(el('div', { class: 'ui-row' }, [btn]));
      controls[item.id] = { input: btn, kind: 'button' };
      continue;
    }
    if (item.type === 'readout') {
      const val = el('span', { class: 'ui-readout', text: item.value ?? '' });
      const row = el('div', { class: 'ui-row ui-readout-row' }, [
        item.label ? el('label', { class: 'ui-label', text: item.label }) : el('span'),
        val,
      ]);
      container.append(row);
      controls[item.id] = { readoutNode: val, kind: 'readout' };
      values[item.id] = item.value ?? '';
      continue;
    }

    const row = el('div', { class: 'ui-row' });
    const labelText = item.label ?? item.id;

    if (item.type === 'toggle') {
      const input = el('input', { type: 'checkbox' });
      input.checked = !!item.value;
      values[item.id] = input.checked;
      input.addEventListener('change', () => {
        values[item.id] = input.checked;
        fire(item.id);
      });
      row.append(el('label', { class: 'ui-label ui-check' }, [input, document.createTextNode(' ' + labelText)]));
      controls[item.id] = { input, kind: 'toggle' };
    } else if (item.type === 'slider') {
      const input = el('input', {
        type: 'range',
        min: String(item.min),
        max: String(item.max),
        step: String(item.step ?? 1),
      });
      input.value = String(item.value ?? item.min);
      values[item.id] = Number(input.value);
      const valLabel = el('span', { class: 'ui-value' });
      const fmt = item.fmt || ((v) => String(v));
      valLabel.textContent = fmt(values[item.id]);
      input.addEventListener('input', () => {
        values[item.id] = Number(input.value);
        valLabel.textContent = fmt(values[item.id]);
        fire(item.id);
      });
      row.append(
        el('label', { class: 'ui-label', text: labelText }),
        el('div', { class: 'ui-slider' }, [input, valLabel]),
      );
      controls[item.id] = { input, valueLabel: valLabel, kind: 'slider', fmt };
    } else if (item.type === 'select') {
      const input = el('select', { class: 'ui-select' });
      for (const opt of item.options) {
        const o = typeof opt === 'object' ? opt : { value: opt, label: String(opt) };
        input.append(el('option', { value: String(o.value), text: o.label }));
      }
      input.value = String(item.value ?? (typeof item.options[0] === 'object' ? item.options[0].value : item.options[0]));
      values[item.id] = input.value;
      input.addEventListener('change', () => {
        values[item.id] = input.value;
        fire(item.id);
      });
      row.append(el('label', { class: 'ui-label', text: labelText }), input);
      controls[item.id] = { input, kind: 'select' };
    }

    container.append(row);
  }

  return {
    values,
    get(id) {
      return values[id];
    },
    set(id, v) {
      const c = controls[id];
      if (!c) return;
      if (c.kind === 'toggle') {
        c.input.checked = !!v;
        values[id] = !!v;
      } else if (c.kind === 'slider') {
        c.input.value = String(v);
        values[id] = Number(v);
        c.valueLabel.textContent = c.fmt(values[id]);
      } else if (c.kind === 'select') {
        c.input.value = String(v);
        values[id] = c.input.value;
      }
    },
    setReadout(id, text) {
      const c = controls[id];
      if (c && c.readoutNode) {
        c.readoutNode.textContent = text;
        values[id] = text;
      }
    },
  };
}
