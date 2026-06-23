import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Editor } from './editor/Editor'
import { Viewer } from './viewer/Viewer'
import { ErrorBoundary } from './ErrorBoundary'

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Editor />} />
          <Route path="/w/:id" element={<Viewer />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  )
}
