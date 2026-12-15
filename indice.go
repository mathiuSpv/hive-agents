// Índice local del historial: SQLite en ~/.gestos/indice.db con búsqueda de texto completo (FTS5) y vínculos
// entre tareas (archivos tocados, tickets, PRs, commits) para relacionar trabajos y proyectos.
// La página lo alimenta con idxSync (tareas y ephemeral tasks) y pide trabajos relacionados con idxRel.
package main

import (
	"bufio"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"unicode"

	_ "modernc.org/sqlite"
)

type docIdx struct {
	ID         string `json:"id"`
	Proyecto   string `json:"proyecto"`
	ProyectoID string `json:"proyectoId"`
	Titulo     string `json:"titulo"`
	Pedido     string `json:"pedido"`
	Resumen    string `json:"resumen"`
	Ticket     string `json:"ticket"`
	Rama       string `json:"rama"`
	Agente     string `json:"agente"`
	Rol        string `json:"rol"`
	Estado     string `json:"estado"`
	Origen     string `json:"origen"`
	JefeID     string `json:"jefeId"`
	Creada     int64  `json:"creada"`
	Act        int64  `json:"act"`
}

type consultaIdx struct {
	ID         string   `json:"id"`
	ProyectoID string   `json:"proyectoId"`
	Ticket     string   `json:"ticket"`
	Texto      string   `json:"texto"`
	Excluir    []string `json:"excluir"`
	Limite     int      `json:"limite"`
}

type relIdx struct {
	ID       string   `json:"id"`
	Proyecto string   `json:"proyecto"`
	Titulo   string   `json:"titulo"`
	Estado   string   `json:"estado"`
	Agente   string   `json:"agente"`
	Act      int64    `json:"act"`
	Resumen  string   `json:"resumen"`
	Archivos []string `json:"archivos"`
	Motivos  []string `json:"motivos"`
	puntos   float64
}

const esquemaIdx = `
CREATE TABLE IF NOT EXISTS tareas(id TEXT PRIMARY KEY, proyecto TEXT, proyecto_id TEXT, titulo TEXT, pedido TEXT, resumen TEXT, resumen_log TEXT DEFAULT '',
  ticket TEXT, rama TEXT, agente TEXT, rol TEXT, estado TEXT, origen TEXT, jefe_id TEXT, creada INTEGER, act INTEGER, log_mtime INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS archivos(tarea_id TEXT, ruta TEXT, PRIMARY KEY(tarea_id, ruta));
CREATE INDEX IF NOT EXISTS archivos_ruta ON archivos(ruta);
CREATE TABLE IF NOT EXISTS refs(tarea_id TEXT, tipo TEXT, valor TEXT, fuente TEXT, PRIMARY KEY(tarea_id, tipo, valor, fuente));
CREATE INDEX IF NOT EXISTS refs_valor ON refs(tipo, valor);
CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(tarea_id UNINDEXED, titulo, pedido, resumen, tokenize='unicode61 remove_diacritics 2');
`

var (
	idxDB   *sql.DB
	idxErr  error
	idxOnce sync.Once

	reTicket = regexp.MustCompile(`#(\d{4,6})\b`)
	rePR     = regexp.MustCompile(`(?i)\bPR\s*#?(\d{2,6})\b|pull(?:request)?/(\d{1,6})\b`)
	reCommit = regexp.MustCompile("(?i)commit\\s+`?([0-9a-f]{7,40})\\b")
	vacias   = map[string]bool{"para": true, "como": true, "pero": true, "esta": true, "este": true, "esto": true, "todo": true, "todos": true, "sobre": true, "entre": true, "cuando": true, "desde": true, "hasta": true, "porque": true, "tarea": true, "proyecto": true, "hacer": true, "quiero": true, "tiene": true, "solo": true, "tambien": true, "cada": true, "donde": true, "algo": true, "nada": true, "https": true, "http": true, "with": true, "that": true, "this": true, "from": true, "leelo": true, "modo": true, "lectura": true}
)

func (a *app) indice() (*sql.DB, error) {
	idxOnce.Do(func() {
		db, err := sql.Open("sqlite", filepath.Join(a.data, "indice.db")+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
		if err != nil {
			idxErr = err
			return
		}
		db.SetMaxOpenConns(1)
		if _, err = db.Exec(esquemaIdx); err != nil {
			idxErr = err
			return
		}
		idxDB = db
	})
	return idxDB, idxErr
}

func normRuta(p string) string {
	return strings.ToLower(filepath.Clean(strings.ReplaceAll(p, "/", `\`)))
}

func refsDe(s string) [][2]string {
	var r [][2]string
	for _, m := range reTicket.FindAllStringSubmatch(s, -1) {
		r = append(r, [2]string{"ticket", m[1]})
	}
	for _, m := range rePR.FindAllStringSubmatch(s, -1) {
		v := m[1]
		if v == "" {
			v = m[2]
		}
		r = append(r, [2]string{"pr", v})
	}
	for _, m := range reCommit.FindAllStringSubmatch(s, -1) {
		r = append(r, [2]string{"commit", strings.ToLower(m[1])[:7]})
	}
	return r
}

type lineaLog struct {
	Type    string `json:"type"`
	Result  string `json:"result"`
	Message struct {
		Content []struct {
			Type  string `json:"type"`
			Name  string `json:"name"`
			Input struct {
				FilePath     string `json:"file_path"`
				NotebookPath string `json:"notebook_path"`
			} `json:"input"`
		} `json:"content"`
	} `json:"message"`
}

func leerLog(ruta string) (archivos []string, refs [][2]string, ultimo string) {
	f, err := os.Open(ruta)
	if err != nil {
		return
	}
	defer f.Close()
	vistos := map[string]bool{}
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 64<<20)
	for sc.Scan() {
		b := sc.Bytes()
		if len(b) == 0 || (!strings.Contains(string(b[:min(len(b), 40)]), `"assistant"`) && !strings.Contains(string(b[:min(len(b), 40)]), `"result"`)) {
			continue
		}
		var l lineaLog
		if json.Unmarshal(b, &l) != nil {
			continue
		}
		if l.Type == "result" && l.Result != "" {
			ultimo = l.Result
			refs = append(refs, refsDe(l.Result)...)
		}
		for _, c := range l.Message.Content {
			if c.Type != "tool_use" {
				continue
			}
			switch c.Name {
			case "Edit", "Write", "MultiEdit", "NotebookEdit":
				p := c.Input.FilePath
				if p == "" {
					p = c.Input.NotebookPath
				}
				if p != "" && !vistos[normRuta(p)] {
					vistos[normRuta(p)] = true
					archivos = append(archivos, normRuta(p))
				}
			}
		}
	}
	return
}

func (a *app) idxSync(L []docIdx) (int, error) {
	db, err := a.indice()
	if err != nil {
		return 0, err
	}
	tx, err := db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	for _, d := range L {
		if d.ID == "" {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO tareas(id,proyecto,proyecto_id,titulo,pedido,resumen,ticket,rama,agente,rol,estado,origen,jefe_id,creada,act) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
			ON CONFLICT(id) DO UPDATE SET proyecto=excluded.proyecto,proyecto_id=excluded.proyecto_id,titulo=excluded.titulo,pedido=excluded.pedido,resumen=excluded.resumen,ticket=excluded.ticket,
			rama=excluded.rama,agente=excluded.agente,rol=excluded.rol,estado=excluded.estado,origen=excluded.origen,jefe_id=excluded.jefe_id,creada=excluded.creada,act=excluded.act`,
			d.ID, d.Proyecto, d.ProyectoID, d.Titulo, d.Pedido, d.Resumen, d.Ticket, d.Rama, d.Agente, d.Rol, d.Estado, d.Origen, d.JefeID, d.Creada, d.Act); err != nil {
			return 0, err
		}
		var mt int64
		var resLog string
		_ = tx.QueryRow(`SELECT log_mtime, COALESCE(resumen_log,'') FROM tareas WHERE id=?`, d.ID).Scan(&mt, &resLog)
		if st, err := os.Stat(filepath.Join(a.data, "logs", d.ID+".jsonl")); err == nil && st.ModTime().UnixMilli() > mt {
			arch, refs, ult := leerLog(filepath.Join(a.data, "logs", d.ID+".jsonl"))
			_, _ = tx.Exec(`DELETE FROM archivos WHERE tarea_id=?`, d.ID)
			_, _ = tx.Exec(`DELETE FROM refs WHERE tarea_id=? AND fuente='log'`, d.ID)
			for _, r := range arch {
				_, _ = tx.Exec(`INSERT OR IGNORE INTO archivos VALUES(?,?)`, d.ID, r)
			}
			for _, r := range refs {
				_, _ = tx.Exec(`INSERT OR IGNORE INTO refs VALUES(?,?,?,'log')`, d.ID, r[0], r[1])
			}
			if len(ult) > 4000 {
				ult = ult[:4000]
			}
			resLog = ult
			_, _ = tx.Exec(`UPDATE tareas SET log_mtime=?, resumen_log=? WHERE id=?`, st.ModTime().UnixMilli(), resLog, d.ID)
		}
		_, _ = tx.Exec(`DELETE FROM refs WHERE tarea_id=? AND fuente='txt'`, d.ID)
		txt := d.Titulo + "\n" + d.Pedido + "\n" + d.Resumen
		if d.Ticket != "" {
			_, _ = tx.Exec(`INSERT OR IGNORE INTO refs VALUES(?,'ticket',?,'txt')`, d.ID, d.Ticket)
		}
		if d.Rama != "" {
			_, _ = tx.Exec(`INSERT OR IGNORE INTO refs VALUES(?,'rama',?,'txt')`, d.ID, strings.ToLower(d.Rama))
		}
		for _, r := range refsDe(txt) {
			_, _ = tx.Exec(`INSERT OR IGNORE INTO refs VALUES(?,?,?,'txt')`, d.ID, r[0], r[1])
		}
		res := d.Resumen
		if res == "" {
			res = resLog
		}
		_, _ = tx.Exec(`DELETE FROM fts WHERE tarea_id=?`, d.ID)
		if _, err := tx.Exec(`INSERT INTO fts(tarea_id,titulo,pedido,resumen) VALUES(?,?,?,?)`, d.ID, d.Titulo, d.Pedido, res); err != nil {
			return 0, err
		}
	}
	return len(L), tx.Commit()
}

func terminos(s string) []string {
	vistos, r := map[string]bool{}, []string{}
	for _, w := range strings.FieldsFunc(strings.ToLower(s), func(c rune) bool { return !unicode.IsLetter(c) && !unicode.IsDigit(c) }) {
		if len([]rune(w)) < 4 || vacias[w] || vistos[w] {
			continue
		}
		vistos[w] = true
		r = append(r, `"`+w+`"`)
		if len(r) >= 16 {
			break
		}
	}
	return r
}

func (a *app) idxRel(q consultaIdx) ([]relIdx, error) {
	db, err := a.indice()
	if err != nil {
		return nil, err
	}
	fuera := map[string]bool{q.ID: true}
	for _, id := range q.Excluir {
		fuera[id] = true
	}
	R := map[string]*relIdx{}
	sumar := func(id string, p float64, motivo string) {
		if id == "" || fuera[id] {
			return
		}
		r := R[id]
		if r == nil {
			r = &relIdx{ID: id}
			R[id] = r
		}
		r.puntos += p
		for _, m := range r.Motivos {
			if m == motivo {
				return
			}
		}
		r.Motivos = append(r.Motivos, motivo)
	}
	tickets := map[string]bool{}
	if q.Ticket != "" {
		tickets[q.Ticket] = true
	}
	for _, r := range refsDe(q.Texto) {
		if r[0] == "ticket" {
			tickets[r[1]] = true
		}
	}
	for tk := range tickets {
		if rows, err := db.Query(`SELECT DISTINCT tarea_id FROM refs WHERE tipo='ticket' AND valor=?`, tk); err == nil {
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					sumar(id, 5, "mismo ticket #"+tk)
				}
			}
			rows.Close()
		}
	}
	if rows, err := db.Query(`SELECT b.tarea_id, COUNT(*) FROM archivos a JOIN archivos b ON a.ruta=b.ruta WHERE a.tarea_id=? AND b.tarea_id<>? GROUP BY b.tarea_id`, q.ID, q.ID); err == nil {
		for rows.Next() {
			var id string
			var n int
			if rows.Scan(&id, &n) == nil {
				sumar(id, min(3, 1+float64(n)*0.5), "archivos en común")
			}
		}
		rows.Close()
	}
	if t := terminos(q.Texto); len(t) >= 2 {
		if rows, err := db.Query(`SELECT tarea_id FROM fts WHERE fts MATCH ? ORDER BY bm25(fts, 0, 3, 1, 1) LIMIT 20`, strings.Join(t, " OR ")); err == nil {
			i := 0
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					sumar(id, 2*(1-float64(i)/20), "tema parecido")
				}
				i++
			}
			rows.Close()
		}
	}
	var L []*relIdx
	for _, r := range R {
		var pid string
		if db.QueryRow(`SELECT COALESCE(proyecto,''),COALESCE(titulo,''),COALESCE(estado,''),COALESCE(agente,''),COALESCE(act,0),CASE WHEN COALESCE(resumen,'')<>'' THEN resumen ELSE COALESCE(resumen_log,'') END,COALESCE(proyecto_id,'') FROM tareas WHERE id=?`, r.ID).
			Scan(&r.Proyecto, &r.Titulo, &r.Estado, &r.Agente, &r.Act, &r.Resumen, &pid) != nil {
			continue
		}
		if q.ProyectoID != "" && pid == q.ProyectoID && r.puntos > 0 {
			r.puntos += 0.5
		}
		if r.puntos < 1.5 {
			continue
		}
		if rs := []rune(strings.Join(strings.Fields(r.Resumen), " ")); len(rs) > 300 {
			r.Resumen = string(rs[:300]) + "…"
		} else {
			r.Resumen = string(rs)
		}
		if rows, err := db.Query(`SELECT ruta FROM archivos WHERE tarea_id=? LIMIT 5`, r.ID); err == nil {
			for rows.Next() {
				var p string
				if rows.Scan(&p) == nil {
					r.Archivos = append(r.Archivos, p)
				}
			}
			rows.Close()
		}
		L = append(L, r)
	}
	sort.Slice(L, func(i, j int) bool { return L[i].puntos > L[j].puntos })
	lim := q.Limite
	if lim <= 0 || lim > 10 {
		lim = 5
	}
	out := []relIdx{}
	for i := 0; i < len(L) && i < lim; i++ {
		out = append(out, *L[i])
	}
	return out, nil
}

func (a *app) idxRefs(id string) ([][2]string, error) {
	db, err := a.indice()
	if err != nil {
		return nil, err
	}
	rows, err := db.Query(`SELECT DISTINCT tipo, valor FROM refs WHERE tarea_id=?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := [][2]string{}
	for rows.Next() {
		var r [2]string
		if rows.Scan(&r[0], &r[1]) == nil {
			out = append(out, r)
		}
	}
	return out, nil
}

func (a *app) idxArch(id string) ([]string, error) {
	db, err := a.indice()
	if err != nil {
		return nil, err
	}
	rows, err := db.Query(`SELECT ruta FROM archivos WHERE tarea_id=?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var r string
		if rows.Scan(&r) == nil {
			out = append(out, r)
		}
	}
	return out, nil
}

func (a *app) idxDirs(id string) ([]string, error) {
	db, err := a.indice()
	if err != nil {
		return nil, err
	}
	rows, err := db.Query(`SELECT ruta FROM archivos WHERE tarea_id=?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	vistos, out := map[string]bool{}, []string{}
	for rows.Next() {
		var r string
		if rows.Scan(&r) != nil {
			continue
		}
		d := filepath.Dir(r)
		for d != "" && !vistos[d] {
			if _, err := os.Stat(d); err == nil {
				vistos[d] = true
				out = append(out, d)
				break
			}
			p := filepath.Dir(d)
			if p == d {
				break
			}
			d = p
		}
	}
	return out, nil
}

func (a *app) ultimoUso() (json.RawMessage, error) {
	ents, err := os.ReadDir(filepath.Join(a.data, "logs"))
	if err != nil {
		return nil, err
	}
	type arch struct {
		ruta string
		mt   int64
	}
	var L []arch
	for _, e := range ents {
		if i, err := e.Info(); err == nil && !e.IsDir() {
			L = append(L, arch{filepath.Join(a.data, "logs", e.Name()), i.ModTime().UnixNano()})
		}
	}
	sort.Slice(L, func(i, j int) bool { return L[i].mt > L[j].mt })
	for k := 0; k < len(L) && k < 8; k++ {
		f, err := os.Open(L[k].ruta)
		if err != nil {
			continue
		}
		var ult json.RawMessage
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 1<<20), 64<<20)
		for sc.Scan() {
			b := sc.Bytes()
			if !strings.Contains(string(b[:min(len(b), 60)]), `"rate_limit_event"`) {
				continue
			}
			var o struct {
				Info json.RawMessage `json:"rate_limit_info"`
			}
			if json.Unmarshal(b, &o) == nil && len(o.Info) > 0 {
				ult = o.Info
			}
		}
		f.Close()
		if ult != nil {
			return ult, nil
		}
	}
	return nil, nil
}
