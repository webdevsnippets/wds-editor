// Entry for the <script> / CDN build: window.WDSEditor is the editor class itself,
// so WDSEditor.init({...}) works without a bundler.
import './styles/wds-editor.css';
import { WDSEditor } from './editor';

export default WDSEditor;
