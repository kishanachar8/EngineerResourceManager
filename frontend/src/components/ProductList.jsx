export default function ProductList({ products, loading, onEdit, onDelete }) {
  if (loading) {
    return (
      <div className="card">
        <h2>Products</h2>
        <p className="state-message">Loading products...</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Products ({products.length})</h2>

      {products.length === 0 ? (
        <p className="state-message">No products yet. Add one above.</p>
      ) : (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product._id}>
                  <td>{product.name}</td>
                  <td>{product.category}</td>
                  <td>${Number(product.price).toFixed(2)}</td>
                  <td>
                    <span className={`badge ${product.stock < 10 ? 'badge-low' : 'badge-ok'}`}>
                      {product.stock}
                    </span>
                  </td>
                  <td>
                    <div className="td-actions">
                      <button
                        className="btn btn-edit"
                        onClick={() => onEdit(product)}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-delete"
                        onClick={() => onDelete(product._id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
