// Genera il file RECORD_ITALIANI_gg_mm_aaaa.xlsx partendo dal modello originale
// (stessi 4 fogli, stessa formattazione), con i dati attuali della scheda Record
// e le righe dei record nuovi evidenziate in giallo.
// Funziona nel browser (ExcelJS da CDN) e in Node (per le prove).

(function (radice) {
  var GIALLO = 'FFFFFF00';
  var COLONNE = 9; // A..I

  function dataDaTesto(t) {
    var m = String(t || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null;
  }

  function valoreGara(g) {
    return /^\d+$/.test(g) ? +g : g;
  }

  function valorePrest(p, concorso) {
    if (!p) return null;
    if (concorso && /^\d+(\.\d+)?$/.test(p)) return +p;
    return p;
  }

  function valoreVento(w, mp) {
    var x = String(w || '').trim();
    if (mp) return x ? x.replace('.', ',') + ' (MP)' : 'MP';
    if (!x) return null;
    if (/^[+-]?\d+(\.\d+)?$/.test(x)) return +x;
    return x;
  }

  function riempi(cella, colore) {
    cella.fill = colore
      ? { type: 'pattern', pattern: 'solid', fgColor: { argb: colore }, bgColor: { indexed: 64 } }
      : { type: 'pattern', pattern: 'none' };
  }

  function nomeFile(aggiornato) {
    var migliore = '', num = 0;
    Object.keys(aggiornato || {}).forEach(function (k) {
      var m = String(aggiornato[k] || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (m && +(m[3] + m[2] + m[1]) > num) { num = +(m[3] + m[2] + m[1]); migliore = m[1] + '_' + m[2] + '_' + m[3]; }
    });
    return 'RECORD_ITALIANI_' + (migliore || 'senza_data') + '.xlsx';
  }

  /** modello: ArrayBuffer/Buffer del file originale; dati: risposta di ?p=record */
  async function generaExcel(ExcelJS, modello, dati) {
    var wb = new ExcelJS.Workbook();
    await wb.xlsx.load(modello);
    var saltati = [];
    // le celle senza stile restano in Arial 10, come nel file originale
    wb.eachSheet(function (ws) {
      for (var r = 1; r <= ws.rowCount; r++) {
        var row = ws.getRow(r);
        for (var c = 1; c <= Math.max(ws.columnCount, COLONNE); c++) {
          var cella = row.getCell(c);
          if (!cella.font || !cella.font.name) cella.font = { name: 'Arial', size: 10 };
        }
      }
    });
    (dati.record || []).forEach(function (d) {
      var ws = wb.getWorksheet(d.foglio);
      if (!ws || !/^\d+$/.test(String(d.riga))) { saltati.push(d); return; }
      var concorso = /CONCORSI/.test(d.foglio);
      var outdoor = !/Indoor/.test(d.foglio);
      var row = ws.getRow(+d.riga);
      var valori = [d.sesso, d.cat, valoreGara(d.gara), d.atleta || null, valorePrest(d.prest, concorso),
        (outdoor || d.w || d.mp) ? valoreVento(d.w, d.mp) : null, dataDaTesto(d.data) || (d.data || null), d.luogo || null, d.societa || null];
      for (var c = 1; c <= COLONNE; c++) {
        var cella = row.getCell(c);
        cella.value = valori[c - 1] == null || valori[c - 1] === '' ? null : valori[c - 1];
        // nessuno sfondo, tranne il giallo per i record nuovi
        riempi(cella, d.nuovo ? GIALLO : null);
      }
    });
    // "Aggiornato al" in fondo a ogni foglio
    wb.eachSheet(function (ws) {
      var data = (dati.aggiornato || {})[ws.name];
      if (!data) return;
      ws.eachRow(function (row) {
        row.eachCell(function (cella, col) {
          if (cella.isMerged && cella.master && cella.master.address !== cella.address) return;
          if (typeof cella.value !== 'string' || !/^Aggiornato/i.test(cella.value)) return;
          if (/\d{2}\/\d{2}\/\d{4}/.test(cella.value)) {
            cella.value = cella.value.replace(/\d{2}\/\d{2}\/\d{4}/, data);
          } else {
            var dopo = row.getCell(col + 2);
            dopo.value = dataDaTesto(data);
          }
        });
      });
    });
    var buffer = await wb.xlsx.writeBuffer();
    return { buffer: buffer, nome: nomeFile(dati.aggiornato), saltati: saltati };
  }

  var api = { generaExcel: generaExcel, nomeFile: nomeFile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else radice.RecordExcel = api;
})(this);
