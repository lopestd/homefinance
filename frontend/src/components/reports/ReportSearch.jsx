const ReportSearch = ({ label, value, onChange, terms, onAdd, onRemove, onClear, count, total }) => (
  <div className="reports-search">
    {terms.length > 0 && (
      <div className="reports-search__terms" aria-label="Termos de pesquisa">
        {terms.map((term, index) => (
          <span className="reports-search__term" key={term}>
            <span>{term}</span>
            <button type="button" onClick={() => onRemove(index)} aria-label={`Remover ${term}`}>×</button>
          </span>
        ))}
      </div>
    )}
    <label className="reports-search__label">
      <span>{label}</span>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Digite um termo e pressione Enter"
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onAdd();
          }
        }}
      />
    </label>
    <button type="button" className="reports-search__clear" onClick={onAdd} disabled={!value.trim()}>Adicionar</button>
    {(value || terms.length > 0) && <button type="button" className="reports-search__clear" onClick={onClear}>Limpar</button>}
    <span className="reports-search__count" role="status">{count} de {total} resultado(s)</span>
  </div>
);

export default ReportSearch;
