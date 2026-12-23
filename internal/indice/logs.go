package indice

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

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

// UltimoUso busca en los logs más nuevos el último aviso de límites de uso de Claude, o nil si no hay.
func (x *Indice) UltimoUso() (json.RawMessage, error) {
	ents, err := os.ReadDir(filepath.Join(x.data, "logs"))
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
			L = append(L, arch{filepath.Join(x.data, "logs", e.Name()), i.ModTime().UnixNano()})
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
